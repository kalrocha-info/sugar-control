"""
Sugar Control - Python + Flet Prototype
Single file: pyinstaller --onefile --noconsole sugar_control.py
"""
import flet as ft
from flet_charts import (
    BarChart,
    BarChartGroup,
    BarChartRod,
    ChartAxis,
    ChartAxisLabel,
    LineChart,
    LineChartData,
    LineChartDataPoint,
)
import sqlite3
import json
import os
import math
import shutil
import sys
from datetime import datetime, date, time, timedelta
from pathlib import Path

import clinical

APP_NAME = "Sugar Control"
GLUCOSE_MIN = clinical.GLUCOSE_MIN
GLUCOSE_MAX = clinical.GLUCOSE_MAX
MAX_BACKUPS = 10
RECENT_MEASUREMENTS_LIMIT = 5
MEASUREMENTS_PAGE_SIZE = 50
REQUIRED_TABLES = {"measurements", "measurement_types"}
MEDICAL_DISCLAIMER = (
    "Uso exclusivo para monitoramento pessoal. "
    "Não substitui aconselhamento médico profissional."
)

_APPDATA = os.getenv("APPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Roaming")
DB_DIR = os.path.join(_APPDATA, APP_NAME)
DB_PATH = os.path.join(DB_DIR, "glucemia.db")
CONFIG_PATH = os.path.join(DB_DIR, "settings.json")

def _load_backup_dir():
    configured = os.getenv("SUGAR_CONTROL_BACKUP_DIR")
    if configured:
        return configured
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            value = json.load(f).get("backup_dir")
            if value:
                return value
    except (OSError, json.JSONDecodeError):
        pass
    return os.path.join(DB_DIR, "backups")

BACKUP_DIR = _load_backup_dir()


def _ensure_dir(path):
    if path:
        os.makedirs(path, exist_ok=True)

def set_backup_dir(path):
    global BACKUP_DIR
    if not path or not str(path).strip():
        raise ValueError("Selecione uma pasta de backup.")
    BACKUP_DIR = os.path.abspath(os.path.expandvars(os.path.expanduser(str(path).strip())))
    _ensure_dir(BACKUP_DIR)
    _ensure_dir(os.path.dirname(CONFIG_PATH))
    try:
        data = {}
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            pass
        data["backup_dir"] = BACKUP_DIR
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    except OSError as ex:
        raise OSError(f"Não foi possível salvar a configuração: {ex}")
    return BACKUP_DIR

# ===== DATABASE =====
def init_db():
    _ensure_dir(os.path.dirname(DB_PATH) or DB_DIR)
    conn = get_conn()
    c = conn.cursor()
    c.executescript("""
        CREATE TABLE IF NOT EXISTS measurement_types (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            display_order INTEGER NOT NULL DEFAULT 0,
            description TEXT
        );
        CREATE TABLE IF NOT EXISTS hba1c_reference (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hba1c_pct REAL NOT NULL,
            avg_glucose_mgdl INTEGER NOT NULL,
            UNIQUE(hba1c_pct)
        );
        CREATE TABLE IF NOT EXISTS measurements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            time TEXT NOT NULL,
            type_id INTEGER NOT NULL,
            glucose INTEGER NOT NULL,
            notes TEXT,
            hba1c_estimated REAL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (type_id) REFERENCES measurement_types(id)
        );
        CREATE INDEX IF NOT EXISTS idx_measurements_date ON measurements(date);
        CREATE INDEX IF NOT EXISTS idx_measurements_type ON measurements(type_id);
    """)
    
    types = [
        (1, 'Jejum', 1, 'Em jejum (mínimo 8h)'),
        (2, '2 hr após café', 2, '2 horas após café da manhã'),
        (3, 'Almoço', 3, 'Antes do almoço'),
        (4, '2 hr após almoço', 4, '2 horas após almoço'),
        (5, 'Almoço (2hr após)', 5, '2 horas após almoço (formato alternativo)'),
        (6, 'Jantar', 6, 'Antes do jantar'),
        (7, '2 hr após jantar', 7, '2 horas após jantar'),
        (8, 'Ceia', 8, 'Antes de dormir'),
        (9, 'Madrugada', 9, 'Durante a madrugada (3h-5h)'),
        (10, 'Controlo', 10, 'Medição de controlo genérica'),
    ]
    c.executemany(
        "INSERT OR IGNORE INTO measurement_types (id, name, display_order, description) VALUES (?, ?, ?, ?)",
        types,
    )
    c.execute("UPDATE measurement_types SET display_order = id WHERE display_order = 0")
    
    hba1c_data = [(4.0,68),(5.0,97),(5.5,111),(6.0,126),(6.5,140),(7.0,154),(7.5,169),(8.0,183),(8.5,197),(9.0,212),(9.5,226),(10.0,240),(10.5,255),(11.0,269),(12.0,298)]
    c.executemany("INSERT OR IGNORE INTO hba1c_reference (hba1c_pct, avg_glucose_mgdl) VALUES (?, ?)", hba1c_data)

    _init_clinical_scales(conn)

    conn.commit()
    conn.close()

def get_conn():
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn

def estimate_hba1c(glucose):
    if glucose is None:
        return None
    return round(((glucose + 46.7) / 28.7) * 10) / 10

# ===== CLINICAL SCALES =====
def _scale_band_rows(bounds):
    """Linhas (índice, inferior, superior, inferior_inclusivo, superior_inclusivo)."""
    b = clinical.validate_bounds(bounds)
    return [
        (0, None, b[0], 0, 0),
        (1, b[0], b[1], 1, 0),
        (2, b[1], b[2], 1, 0),
        (3, b[2], b[3], 1, 0),
        (4, b[3], b[4], 1, 1),
        (5, b[4], b[5], 0, 1),
        (6, b[5], b[6], 0, 1),
        (7, b[6], b[7], 0, 1),
        (8, b[7], None, 0, 0),
    ]


def _replace_scale_bands(conn, scale_id, bounds):
    conn.execute("DELETE FROM clinical_scale_bands WHERE scale_id = ?", (scale_id,))
    conn.executemany(
        "INSERT INTO clinical_scale_bands "
        "(scale_id, band_index, lower_value, upper_value, lower_inclusive, upper_inclusive) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        [(scale_id, *row) for row in _scale_band_rows(bounds)],
    )


def _insert_scale(conn, name, kind, bounds, is_active=False):
    cursor = conn.execute(
        "INSERT INTO clinical_scales (name, kind, is_system, is_active) VALUES (?, ?, ?, ?)",
        (name, kind, 1 if kind == "standard" else 0, 1 if is_active else 0),
    )
    scale_id = cursor.lastrowid
    _replace_scale_bands(conn, scale_id, bounds)
    return scale_id


def _init_clinical_scales(conn):
    """Cria/migra as tabelas de escalas sem destruir dados existentes.

    Idempotente: pode correr em cada arranque e após restaurar/importar um
    backup antigo (sem tabelas de escalas), preservando as medições.
    """
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS clinical_scales (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL COLLATE NOCASE UNIQUE,
            kind TEXT NOT NULL CHECK (kind IN ('standard', 'custom')),
            is_system INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS clinical_scale_bands (
            scale_id INTEGER NOT NULL REFERENCES clinical_scales(id) ON DELETE CASCADE,
            band_index INTEGER NOT NULL,
            lower_value INTEGER,
            upper_value INTEGER,
            lower_inclusive INTEGER NOT NULL DEFAULT 0,
            upper_inclusive INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (scale_id, band_index)
        );
    """)

    # Escala padrão fixa: criar se faltar e repor sempre os valores oficiais.
    standard = conn.execute(
        "SELECT id FROM clinical_scales WHERE kind = 'standard' ORDER BY id LIMIT 1"
    ).fetchone()
    if standard is None:
        name = clinical.STANDARD_SCALE_NAME
        if conn.execute(
            "SELECT 1 FROM clinical_scales WHERE name = ? COLLATE NOCASE", (name,)
        ).fetchone():
            name = f"{name} (sistema)"
        standard_id = _insert_scale(conn, name, "standard", clinical.STANDARD_BOUNDS)
    else:
        standard_id = standard[0]
        conn.execute(
            "UPDATE clinical_scales SET is_system = 1 WHERE id = ?", (standard_id,)
        )
        _replace_scale_bands(conn, standard_id, clinical.STANDARD_BOUNDS)

    # Primeira personalizável (base de Carlos) só quando ainda não há nenhuma.
    custom_count = conn.execute(
        "SELECT COUNT(*) FROM clinical_scales WHERE kind = 'custom'"
    ).fetchone()[0]
    base_id = None
    if custom_count == 0:
        base_id = _insert_scale(
            conn, clinical.BASE_CUSTOM_SCALE_NAME, "custom", clinical.BASE_CUSTOM_BOUNDS
        )

    # Garantir exatamente uma escala ativa, sem trocar a escolha do utilizador.
    active_ids = [
        r[0] for r in conn.execute(
            "SELECT id FROM clinical_scales WHERE is_active = 1 ORDER BY id"
        ).fetchall()
    ]
    if len(active_ids) != 1:
        if active_ids:
            keep = active_ids[0]
        elif base_id is not None:
            keep = base_id
        else:
            row = conn.execute(
                "SELECT id FROM clinical_scales WHERE kind = 'custom' ORDER BY id LIMIT 1"
            ).fetchone()
            keep = row[0] if row else standard_id
        conn.execute("UPDATE clinical_scales SET is_active = 0")
        conn.execute("UPDATE clinical_scales SET is_active = 1 WHERE id = ?", (keep,))

    conn.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_clinical_scales_one_active "
        "ON clinical_scales(is_active) WHERE is_active = 1"
    )


def _scale_dict(conn, row):
    scale_id, name, kind, is_system, is_active = row
    band_rows = conn.execute(
        "SELECT upper_value FROM clinical_scale_bands "
        "WHERE scale_id = ? AND upper_value IS NOT NULL ORDER BY band_index",
        (scale_id,),
    ).fetchall()
    bounds = clinical.validate_bounds([r[0] for r in band_rows])
    return {
        "id": scale_id,
        "name": name,
        "kind": kind,
        "is_system": bool(is_system),
        "is_active": bool(is_active),
        "bounds": list(bounds),
        "bands": clinical.describe_bands(bounds),
    }


_SCALE_COLUMNS = "id, name, kind, is_system, is_active"


def _fetch_scale(conn, scale_id):
    row = conn.execute(
        f"SELECT {_SCALE_COLUMNS} FROM clinical_scales WHERE id = ?", (scale_id,)
    ).fetchone()
    if row is None:
        raise ValueError("Escala não encontrada.")
    return _scale_dict(conn, row)


def _validate_scale_name(conn, name, exclude_id=None):
    clean = str(name or "").strip()
    if not clean:
        raise ValueError("Informe um nome para a escala.")
    if len(clean) > 80:
        raise ValueError("O nome da escala deve ter no máximo 80 caracteres.")
    if clean.casefold() == clinical.STANDARD_SCALE_NAME.casefold() and exclude_id is None:
        raise ValueError(f"O nome '{clinical.STANDARD_SCALE_NAME}' está reservado.")
    query = "SELECT id FROM clinical_scales WHERE name = ? COLLATE NOCASE"
    params = [clean]
    if exclude_id is not None:
        query += " AND id != ?"
        params.append(exclude_id)
    if conn.execute(query, params).fetchone():
        raise ValueError(f"Já existe uma escala com o nome '{clean}'.")
    return clean


def list_scales():
    conn = get_conn()
    try:
        rows = conn.execute(
            f"SELECT {_SCALE_COLUMNS} FROM clinical_scales "
            "ORDER BY CASE kind WHEN 'standard' THEN 0 ELSE 1 END, name COLLATE NOCASE"
        ).fetchall()
        return [_scale_dict(conn, row) for row in rows]
    finally:
        conn.close()


def get_scale(scale_id):
    conn = get_conn()
    try:
        return _fetch_scale(conn, scale_id)
    finally:
        conn.close()


def get_active_scale():
    conn = get_conn()
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'clinical_scales'"
        ).fetchone()
        if not has_table:
            conn.close()
            init_db()
            conn = get_conn()
        row = conn.execute(
            f"SELECT {_SCALE_COLUMNS} FROM clinical_scales WHERE is_active = 1 LIMIT 1"
        ).fetchone()
        if row is None:
            conn.close()
            init_db()
            conn = get_conn()
            row = conn.execute(
                f"SELECT {_SCALE_COLUMNS} FROM clinical_scales WHERE is_active = 1 LIMIT 1"
            ).fetchone()
        return _scale_dict(conn, row)
    finally:
        conn.close()


def create_scale(name, bounds=None):
    bounds = clinical.validate_bounds(
        clinical.BASE_CUSTOM_BOUNDS if bounds is None else bounds
    )
    conn = get_conn()
    try:
        clean_name = _validate_scale_name(conn, name)
        scale_id = _insert_scale(conn, clean_name, "custom", bounds)
        conn.commit()
        return _fetch_scale(conn, scale_id)
    finally:
        conn.close()


def update_scale(scale_id, name=None, bounds=None):
    if name is None and bounds is None:
        raise ValueError("Informe o nome ou os limites a atualizar.")
    conn = get_conn()
    try:
        scale = _fetch_scale(conn, scale_id)
        if scale["kind"] == "standard":
            raise ValueError("A escala padrão médica é fixa e não pode ser editada.")
        if name is not None:
            clean_name = _validate_scale_name(conn, name, exclude_id=scale_id)
            conn.execute(
                "UPDATE clinical_scales SET name = ?, updated_at = datetime('now') WHERE id = ?",
                (clean_name, scale_id),
            )
        if bounds is not None:
            _replace_scale_bands(conn, scale_id, clinical.validate_bounds(bounds))
            conn.execute(
                "UPDATE clinical_scales SET updated_at = datetime('now') WHERE id = ?",
                (scale_id,),
            )
        conn.commit()
        return _fetch_scale(conn, scale_id)
    finally:
        conn.close()


def delete_scale(scale_id):
    conn = get_conn()
    try:
        scale = _fetch_scale(conn, scale_id)
        if scale["kind"] == "standard":
            raise ValueError("A escala padrão médica não pode ser excluída.")
        if scale["is_active"]:
            raise ValueError(
                "A escala ativa não pode ser excluída. Ative outra escala primeiro."
            )
        conn.execute("DELETE FROM clinical_scales WHERE id = ?", (scale_id,))
        conn.commit()
        return True
    finally:
        conn.close()


def duplicate_scale(scale_id, new_name=None):
    conn = get_conn()
    try:
        scale = _fetch_scale(conn, scale_id)
        if new_name is None:
            base_name = f"Cópia de {scale['name']}"
            candidate = base_name
            suffix = 2
            while conn.execute(
                "SELECT 1 FROM clinical_scales WHERE name = ? COLLATE NOCASE",
                (candidate,),
            ).fetchone():
                candidate = f"{base_name} ({suffix})"
                suffix += 1
            clean_name = candidate
        else:
            clean_name = _validate_scale_name(conn, new_name)
        new_id = _insert_scale(conn, clean_name, "custom", scale["bounds"])
        conn.commit()
        return _fetch_scale(conn, new_id)
    finally:
        conn.close()


def activate_scale(scale_id):
    conn = get_conn()
    try:
        _fetch_scale(conn, scale_id)
        conn.execute("UPDATE clinical_scales SET is_active = 0 WHERE is_active = 1")
        conn.execute(
            "UPDATE clinical_scales SET is_active = 1, updated_at = datetime('now') WHERE id = ?",
            (scale_id,),
        )
        conn.commit()
        return _fetch_scale(conn, scale_id)
    finally:
        conn.close()


def reset_scale(scale_id):
    """Repõe os valores base (personalização inicial) numa escala personalizável."""
    conn = get_conn()
    try:
        scale = _fetch_scale(conn, scale_id)
        if scale["kind"] == "standard":
            raise ValueError("A escala padrão médica já tem os valores oficiais fixos.")
        _replace_scale_bands(conn, scale_id, clinical.BASE_CUSTOM_BOUNDS)
        conn.execute(
            "UPDATE clinical_scales SET updated_at = datetime('now') WHERE id = ?",
            (scale_id,),
        )
        conn.commit()
        return _fetch_scale(conn, scale_id)
    finally:
        conn.close()

# ===== DATA ACCESS =====
def get_types():
    conn = get_conn()
    rows = conn.execute("SELECT id, name, display_order, description FROM measurement_types ORDER BY display_order").fetchall()
    conn.close()
    return [{"id": r[0], "name": r[1], "display_order": r[2], "description": r[3]} for r in rows]

def get_measurements(filters=None):
    filters = filters or {}
    conn = get_conn()
    try:
        where = "WHERE 1=1"
        params = []
        if filters.get("from"):
            where += " AND date >= ?"; params.append(filters["from"])
        if filters.get("to"):
            where += " AND date <= ?"; params.append(filters["to"])
        if filters.get("type"):
            t = conn.execute("SELECT id FROM measurement_types WHERE name = ?", (filters["type"],)).fetchone()
            if t:
                where += " AND type_id = ?"; params.append(t[0])
        limit = max(1, min(int(filters.get("limit", 100)), 1000))
        offset = max(0, int(filters.get("offset", 0)))
        sort_direction = "ASC" if filters.get("sort") == "asc" else "DESC"
        sort_field = filters.get("sort_by", "date")
        if sort_field == "type":
            order_by = f"mt.display_order {sort_direction}"
        elif sort_field == "glucose":
            order_by = f"m.glucose {sort_direction}"
        else:
            order_by = f"m.date {sort_direction}, m.time {sort_direction}"
        q = f"""
            SELECT m.id, m.date, m.time, m.glucose, m.notes, m.hba1c_estimated, m.created_at,
                   mt.name as type, mt.display_order
            FROM measurements m
            JOIN measurement_types mt ON m.type_id = mt.id
            {where}
            ORDER BY {order_by}
            LIMIT ? OFFSET ?
        """
        rows = conn.execute(q, params + [limit, offset]).fetchall()
        total = conn.execute(f"SELECT COUNT(*) FROM measurements {where}", params).fetchone()[0]
    finally:
        conn.close()
    return [{"id": r[0], "date": r[1], "time": r[2], "glucose": r[3], "notes": r[4],
             "hba1c_estimated": r[5], "created_at": r[6], "type": r[7], "display_order": r[8]} for r in rows], total


_MAX_DAYS_IN_MONTH = {
    1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30,
    7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
}


def format_date_br(value):
    s = str(value or "").strip()
    if not s:
        return ""
    if "/" in s and len(s) == 10:
        return s
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").strftime("%d/%m/%Y")
    except ValueError:
        return s


def parse_date_br_to_iso(value):
    s = str(value or "").strip()
    if not s:
        raise ValueError("Data obrigatória. Informe no padrão dd/mm/aaaa.")
    if len(s) != 10 or s[2] != "/" or s[5] != "/":
        raise ValueError("Data fora do padrão dd/mm/aaaa (ex: 16/12/2026).")
    parts = s.split("/")
    if not all(p.isdigit() for p in parts):
        raise ValueError("Data fora do padrão dd/mm/aaaa: digite apenas números.")
    day, month, year = int(parts[0]), int(parts[1]), int(parts[2])
    if year < 1900 or year > 2100:
        raise ValueError("Ano inválido: informe um ano entre 1900 e 2100 (dd/mm/aaaa).")
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        raise ValueError(f"Data inexistente no calendário: {s}. Verifique dia e mês (dd/mm/aaaa).")


def validate_time_hhmm(value):
    s = str(value or "").strip()
    if not s:
        raise ValueError("Hora obrigatória. Informe no padrão HH:mm.")
    if len(s) != 5 or s[2] != ":":
        raise ValueError("Hora fora do padrão HH:mm (ex: 08:30).")
    hh_s, mm_s = s.split(":")
    if not (hh_s.isdigit() and mm_s.isdigit()):
        raise ValueError("Hora fora do padrão HH:mm: digite apenas números.")
    hh, mm = int(hh_s), int(mm_s)
    if hh > 23:
        raise ValueError("Hora inválida: o valor da hora deve estar entre 00 e 23 (HH:mm).")
    if mm > 59:
        raise ValueError("Minuto inválido: os minutos devem estar entre 00 e 59 (HH:mm).")
    return s


def apply_date_mask(previous, raw):
    prev = previous or ""
    text = raw or ""
    if text == prev:
        return prev, None, False

    # Allow deletions cleanly when no invalid characters were introduced
    if len(text) < len(prev):
        if all(c.isdigit() or c == "/" for c in text) and text.count("/") <= 2:
            return text, None, False
        return prev, "Data fora do padrão dd/mm/aaaa: digite apenas números.", True

    if any(not (c.isdigit() or c == "/") for c in text):
        return prev, "Data fora do padrão dd/mm/aaaa: apenas números são permitidos.", True

    if text.count("/") > 2:
        return prev, "Data fora do padrão dd/mm/aaaa: excesso de barras '/'.", True

    if "/" not in text:
        if len(text) > 8:
            return prev, "Data fora do padrão dd/mm/aaaa: máximo de 8 dígitos.", True
        day_s = text[:2]
        month_s = text[2:4]
        year_s = text[4:8]
        err = _validate_date_parts(day_s, month_s, year_s)
        if err:
            return prev, err, True
        if len(text) == 1:
            return text, None, False
        if len(text) == 2:
            return f"{day_s}/", None, False
        if len(text) == 3:
            return f"{day_s}/{month_s}", None, False
        if len(text) == 4:
            return f"{day_s}/{month_s}/", None, False
        return f"{day_s}/{month_s}/{year_s}", None, False

    parts = text.split("/")
    # Handle typing the first year digit immediately after deleting the 2nd slash (e.g. "16/12" + "2" -> "16/12/2")
    if len(parts) == 2 and len(parts[0]) == 2 and len(parts[1]) == 3 and prev == f"{parts[0]}/{parts[1][:2]}":
        parts = [parts[0], parts[1][:2], parts[1][2:]]

    if len(parts) == 2:
        day_s, month_s = parts[0], parts[1]
        year_s = ""
    else:
        day_s, month_s, year_s = parts[0], parts[1], parts[2]

    if len(day_s) > 2 or len(month_s) > 2 or len(year_s) > 4:
        return prev, "Data fora do padrão dd/mm/aaaa: quantidade de dígitos inválida.", True

    err = _validate_date_parts(day_s, month_s, year_s)
    if err:
        return prev, err, True

    if len(parts) == 2 and len(day_s) == 2 and len(month_s) == 2:
        return f"{day_s}/{month_s}/", None, False
    if len(parts) == 2:
        return f"{day_s}/{month_s}", None, False
    return f"{day_s}/{month_s}/{year_s}", None, False


def _validate_date_parts(day_s, month_s, year_s):
    if len(day_s) == 1 and int(day_s) > 3:
        return "Dia inválido: o primeiro dígito do dia deve ser 0, 1, 2 ou 3 (dd/mm/aaaa)."
    if len(day_s) == 2:
        day_val = int(day_s)
        if day_val < 1 or day_val > 31:
            return "Dia inválido: o dia deve estar entre 01 e 31 (dd/mm/aaaa)."
    if len(month_s) == 1 and int(month_s) > 1:
        return "Mês inválido: o primeiro dígito do mês deve ser 0 ou 1 (dd/mm/aaaa)."
    if len(month_s) == 2:
        month_val = int(month_s)
        if month_val < 1 or month_val > 12:
            return "Mês inválido: o mês deve estar entre 01 e 12 (dd/mm/aaaa)."
    if len(day_s) == 2 and len(month_s) == 2:
        day_val, month_val = int(day_s), int(month_s)
        if day_val > _MAX_DAYS_IN_MONTH[month_val]:
            return f"Dia {day_s} inválido para o mês {month_s} (dd/mm/aaaa)."
    if len(day_s) == 2 and len(month_s) == 2 and len(year_s) == 4:
        year_val = int(year_s)
        if year_val < 1900 or year_val > 2100:
            return "Ano inválido: informe um ano entre 1900 e 2100 (dd/mm/aaaa)."
        try:
            date(year_val, int(month_s), int(day_s))
        except ValueError:
            return f"Data inexistente no calendário: {day_s}/{month_s}/{year_s} (dd/mm/aaaa)."
    return None


def apply_time_mask(previous, raw):
    prev = previous or ""
    text = raw or ""
    if text == prev:
        return prev, None, False

    if len(text) < len(prev):
        if all(c.isdigit() or c == ":" for c in text) and text.count(":") <= 1:
            return text, None, False
        return prev, "Hora fora do padrão HH:mm: digite apenas números.", True

    if any(not (c.isdigit() or c == ":") for c in text):
        return prev, "Hora fora do padrão HH:mm: apenas números são permitidos.", True

    if text.count(":") > 1:
        return prev, "Hora fora do padrão HH:mm: excesso de ':'.", True

    if ":" not in text:
        if len(text) > 4:
            return prev, "Hora fora do padrão HH:mm: máximo de 4 dígitos.", True
        h_s = text[:2]
        m_s = text[2:4]
        err = _validate_time_parts(h_s, m_s)
        if err:
            return prev, err, True
        if len(text) == 1:
            return text, None, False
        if len(text) == 2:
            return f"{h_s}:", None, False
        return f"{h_s}:{m_s}", None, False

    h_s, m_s = text.split(":")
    if len(h_s) > 2 or len(m_s) > 2:
        return prev, "Hora fora do padrão HH:mm: use 2 dígitos para hora e 2 para minuto.", True

    err = _validate_time_parts(h_s, m_s)
    if err:
        return prev, err, True
    return f"{h_s}:{m_s}", None, False


def _validate_time_parts(h_s, m_s):
    if len(h_s) == 1 and int(h_s) > 2:
        return "Hora inválida: o primeiro dígito da hora deve ser 0, 1 ou 2 (00–23)."
    if len(h_s) == 2 and int(h_s) > 23:
        return "Hora inválida: a hora deve estar entre 00 e 23 (HH:mm)."
    if len(m_s) >= 1 and int(m_s[0]) > 5:
        return "Minuto inválido: o primeiro dígito dos minutos deve ser de 0 a 5 (00–59)."
    if len(m_s) == 2 and int(m_s) > 59:
        return "Minuto inválido: os minutos devem estar entre 00 e 59 (HH:mm)."
    return None


def _validate_measurement(data):
    date_s = str(data.get("date", "")).strip()
    time_s = str(data.get("time", "")).strip()
    if "/" in date_s:
        date_s = parse_date_br_to_iso(date_s)
    else:
        try:
            datetime.strptime(date_s, "%Y-%m-%d")
        except ValueError:
            raise ValueError("Data inválida. Use o formato dd/mm/aaaa.")
    time_fmt = "%H:%M" if len(time_s) == 5 else "%H:%M:%S" if len(time_s) == 8 else None
    if time_fmt is None:
        raise ValueError("Hora inválida. Use o formato HH:MM.")
    try:
        datetime.strptime(time_s, time_fmt)
    except ValueError:
        raise ValueError("Hora inválida. Use o formato HH:MM.")
    try:
        glucose = int(data.get("glucose"))
    except (TypeError, ValueError):
        raise ValueError("Glicemia deve ser um número inteiro.")
    if not (GLUCOSE_MIN <= glucose <= GLUCOSE_MAX):
        raise ValueError(f"Glicemia fora da faixa permitida ({GLUCOSE_MIN}-{GLUCOSE_MAX} mg/dL).")
    if not str(data.get("type", "")).strip():
        raise ValueError("Selecione o tipo de medição.")
    return date_s, time_s, glucose


def create_measurement(data):
    date_s, time_s, glucose = _validate_measurement(data)
    conn = get_conn()
    try:
        t = conn.execute("SELECT id FROM measurement_types WHERE name = ?", (data["type"],)).fetchone()
        if not t:
            raise ValueError(f"Tipo inválido: {data['type']}")
        hba1c = estimate_hba1c(glucose)
        c = conn.execute("""INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, datetime('now'))""",
                         (date_s, time_s, t[0], glucose, data.get("notes", ""), hba1c))
        conn.commit()
        new_id = c.lastrowid
    finally:
        conn.close()
    return {
        **data,
        "id": new_id,
        "date": date_s,
        "time": time_s,
        "glucose": glucose,
        "hba1c_estimated": hba1c,
    }

def update_measurement(id, data):
    date_s, time_s, glucose = _validate_measurement(data)
    conn = get_conn()
    try:
        type_row = conn.execute(
            "SELECT id FROM measurement_types WHERE name = ?", (data["type"],)
        ).fetchone()
        if not type_row:
            raise ValueError(f"Tipo inválido: {data['type']}")
        hba1c = estimate_hba1c(glucose)
        cursor = conn.execute(
            """UPDATE measurements
               SET date=?, time=?, type_id=?, glucose=?, notes=?, hba1c_estimated=?
               WHERE id=?""",
            (date_s, time_s, type_row[0], glucose, data.get("notes", ""), hba1c, id),
        )
        conn.commit()
        if cursor.rowcount == 0:
            raise ValueError("Medição não encontrada.")
    finally:
        conn.close()
    return {
        "id": id,
        "date": date_s,
        "time": time_s,
        "type": data["type"],
        "glucose": glucose,
        "notes": data.get("notes", ""),
        "hba1c_estimated": hba1c,
    }


def delete_measurement(id):
    conn = get_conn()
    try:
        c = conn.execute("DELETE FROM measurements WHERE id = ?", (id,))
        conn.commit()
        return c.rowcount > 0
    finally:
        conn.close()


# ===== BACKUP/RESTORE =====
def _is_valid_db(path):
    if not os.path.exists(path):
        return False
    try:
        conn = sqlite3.connect(path)
        try:
            names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        finally:
            conn.close()
        return REQUIRED_TABLES.issubset(names)
    except sqlite3.Error:
        return False


def _remove_db_sidecars():
    for suffix in ("-wal", "-shm"):
        p = DB_PATH + suffix
        if os.path.exists(p):
            try:
                os.remove(p)
            except OSError:
                pass


def create_backup():
    if not os.path.exists(DB_PATH):
        raise FileNotFoundError("Banco de dados não encontrado.")
    _ensure_dir(BACKUP_DIR)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    backup_name = f"glucemia_backup_{timestamp}.db"
    backup_path = os.path.join(BACKUP_DIR, backup_name)
    src = sqlite3.connect(DB_PATH)
    try:
        dst = sqlite3.connect(backup_path)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()

    # Keep only the last MAX_BACKUPS backups
    backups = sorted(Path(BACKUP_DIR).glob("glucemia_backup_*.db"))
    for old_backup in backups[:-MAX_BACKUPS]:
        try:
            old_backup.unlink()
        except OSError:
            pass

    return backup_path


def list_backups():
    if not os.path.isdir(BACKUP_DIR):
        return []
    result = []
    for b in sorted(Path(BACKUP_DIR).glob("glucemia_backup_*.db"), reverse=True):
        st = b.stat()
        result.append({"name": b.name, "path": str(b), "size": st.st_size,
                       "mtime": datetime.fromtimestamp(st.st_mtime)})
    return result


def _replace_db_from(src_path):
    if not _is_valid_db(src_path):
        raise ValueError("Arquivo inválido: não é um backup do Sugar Control.")
    # Safety backup of the current database before overwriting it
    if os.path.exists(DB_PATH):
        create_backup()
    _remove_db_sidecars()
    shutil.copy2(src_path, DB_PATH)


def restore_backup(backup_path):
    if not os.path.exists(backup_path):
        raise FileNotFoundError(f"Backup não encontrado: {backup_path}")
    _replace_db_from(backup_path)
    init_db()  # migra bases antigas (ex.: cria as tabelas de escalas)
    return True


def export_backup(backup_path, dest_path):
    if not os.path.exists(backup_path):
        raise FileNotFoundError(f"Backup não encontrado: {backup_path}")
    parent = os.path.dirname(os.path.abspath(dest_path))
    if parent and not os.path.exists(parent):
        os.makedirs(parent, exist_ok=True)
    shutil.copy2(backup_path, dest_path)
    return dest_path


def import_backup(src_path):
    if not os.path.exists(src_path):
        raise FileNotFoundError(f"Arquivo não encontrado: {src_path}")
    _replace_db_from(src_path)
    init_db()  # migra bases antigas (ex.: cria as tabelas de escalas)
    return True


def get_backup_dir():
    return BACKUP_DIR


def get_db_path():
    return DB_PATH

def generate_simple_pdf(dest_path, title, summary, measurements, scale=None):
    if scale is None:
        scale = get_active_scale()
    def pdf_text(value):
        text = str(value).replace("\r", " ").replace("\n", " ")
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    def wrap_line(text, max_chars=95):
        if len(text) <= max_chars:
            return [text]
        chunks = []
        remaining = text
        while len(remaining) > max_chars:
            split_at = remaining.rfind(" ", 0, max_chars)
            if split_at <= 0:
                split_at = max_chars
            chunks.append(remaining[:split_at].rstrip())
            remaining = remaining[split_at:].lstrip()
        if remaining:
            chunks.append(remaining)
        return chunks

    lines = [
        f"Medições: {summary.get('total', 0)}",
        f"Média: {summary.get('avg_glucose', 0)} mg/dL",
        f"HbA1c estimada: {summary.get('hba1c_estimated') or '—'}%",
        f"Percentual no alvo: {summary.get('pct_in_target', 0)}%",
        f"Escala ativa: {scale['name']}",
        "",
    ]
    for row in measurements:
        note = row.get("notes") or ""
        comment = f"Observação registrada: {note}" if note else ""
        entry = (
            f"{row['date']} {row['time'][:5]} - {row['type']} - "
            f"{row['glucose']} mg/dL{(' - ' + comment) if comment else ''}"
        )
        lines.extend(wrap_line(entry))
        band = clinical.classify(row["glucose"], scale["bounds"])
        if band["severity"] != "Ideal":
            lines.append(
                f"  Comentário: {band['label']} ({band['severity']}); "
                "acompanhar orientação médica."
            )

    pages_ops = []

    def start_page(page_num):
        ops = [
            "BT /F1 16 Tf 50 800 Td (Sugar Control) Tj ET",
            f"BT /F1 12 Tf 50 778 Td ({pdf_text(title)}) Tj ET",
        ]
        if page_num == 1:
            ops.append(f"BT /F1 10 Tf 50 756 Td ({pdf_text('Resumo')}) Tj ET")
            return ops, 738
        return ops, 752

    current_ops, y = start_page(1)
    for line in lines:
        if y < 65:
            pages_ops.append(current_ops)
            current_ops, y = start_page(len(pages_ops) + 1)
        current_ops.append(f"BT /F1 9 Tf 50 {y} Td ({pdf_text(line)}) Tj ET")
        y -= 14
    pages_ops.append(current_ops)

    total_pages = len(pages_ops)
    for idx, ops in enumerate(pages_ops, start=1):
        footer = f"{MEDICAL_DISCLAIMER}  |  Página {idx} de {total_pages}"
        ops.append(f"BT /F1 8 Tf 50 32 Td ({pdf_text(footer)}) Tj ET")

    page_obj_ids = [4 + i * 2 for i in range(total_pages)]
    kids_ref = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        f"2 0 obj\n<< /Type /Pages /Kids [{kids_ref}] /Count {total_pages} >>\nendobj\n".encode("ascii"),
        b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    ]

    for i, ops in enumerate(pages_ops):
        page_id = 4 + i * 2
        stream_id = page_id + 1
        stream_bytes = ("\n".join(ops) + "\n").encode("cp1252", errors="replace")
        page_obj = (
            f"{page_id} 0 obj\n"
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {stream_id} 0 R >>\n"
            f"endobj\n"
        ).encode("ascii")
        stream_obj = (
            f"{stream_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"endstream\nendobj\n"
        )
        objects.append(page_obj)
        objects.append(stream_obj)

    pdf_chunks = [b"%PDF-1.4\n"]
    offsets = [0]
    current_offset = len(pdf_chunks[0])
    for obj in objects:
        offsets.append(current_offset)
        pdf_chunks.append(obj)
        current_offset += len(obj)

    xref_offset = current_offset
    xref_lines = [f"xref\n0 {len(objects) + 1}\n", "0000000000 65535 f \n"]
    for offset in offsets[1:]:
        xref_lines.append(f"{offset:010d} 00000 n \n")
    xref_lines.append(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n")
    pdf_chunks.append("".join(xref_lines).encode("ascii"))

    with open(dest_path, "wb") as f:
        f.write(b"".join(pdf_chunks))
    return dest_path


def get_db_size():
    if os.path.exists(DB_PATH):
        return os.path.getsize(DB_PATH)
    return 0


def get_measurements_count():
    conn = get_conn()
    count = conn.execute("SELECT COUNT(*) FROM measurements").fetchone()[0]
    conn.close()
    return count


def _json_values(raw):
    try:
        return sorted(json.loads(raw)) if raw else []
    except (TypeError, ValueError):
        return []


def get_summary(filters=None):
    filters = filters or {}
    # Uma só escala ativa classifica tudo: % no alvo, alertas e distribuição
    # seguem as suas faixas e os mesmos rótulos médicos, seja a padrão
    # internacional ou uma personalizável.
    active_scale = get_active_scale()
    scale_bounds = active_scale["bounds"]
    conn = get_conn()
    try:
        where = "WHERE 1=1"
        params = []
        if filters.get("from"):
            where += " AND date >= ?"; params.append(filters["from"])
        if filters.get("to"):
            where += " AND date <= ?"; params.append(filters["to"])

        general = conn.execute(f"""
            SELECT COUNT(*) as total, AVG(glucose) as avg_glucose,
                   MIN(glucose) as min_glucose, MAX(glucose) as max_glucose,
                   MAX(date) as last_date
            FROM measurements {where}
        """, params).fetchone()

        by_type = conn.execute(f"""
            SELECT mt.name as type, COUNT(*) as count, AVG(glucose) as avg_glucose,
                   MIN(glucose) as min_glucose, MAX(glucose) as max_glucose
            FROM measurements m
            JOIN measurement_types mt ON m.type_id = mt.id
            {where}
            GROUP BY mt.id, mt.name, mt.display_order
            ORDER BY mt.display_order
        """, params).fetchall()

        last = conn.execute(f"""
            SELECT m.glucose, m.date, m.time, mt.name as type
            FROM measurements m
            JOIN measurement_types mt ON m.type_id = mt.id
            {where}
            ORDER BY m.date DESC, m.time DESC LIMIT 1
        """, params).fetchone()

        avg_glucose = general[1] or 0
        hba1c = estimate_hba1c(avg_glucose) if avg_glucose else None
        # Apenas informativo no cartão HbA1c; já não define alvo nem alertas.
        is_diabetic = bool(hba1c is not None and hba1c >= 6.5)

        glucose_values = [row[0] for row in conn.execute(
            f"SELECT glucose FROM measurements {where}", params
        ).fetchall()]

        trends = conn.execute(f"""
            SELECT date as period, AVG(glucose) as avg_glucose, COUNT(*) as count
            FROM measurements {where}
            GROUP BY date ORDER BY date
        """, params).fetchall()

        by_type_chart = conn.execute(f"""
            SELECT mt.name as type, json_group_array(glucose) as glucose_values, COUNT(*) as count,
                   AVG(glucose) as avg_glucose, MIN(glucose) as min_glucose, MAX(glucose) as max_glucose
            FROM measurements m JOIN measurement_types mt ON m.type_id = mt.id
            {where} GROUP BY mt.id, mt.name, mt.display_order ORDER BY mt.display_order
        """, params).fetchall()
    finally:
        conn.close()

    total_count = general[0] or 0

    # Distribuição pelas 9 faixas da escala ativa (rótulos médicos iguais
    # nas duas escalas; só os valores dos intervalos mudam).
    band_counts = [0] * clinical.BAND_COUNT
    for value in glucose_values:
        band_counts[clinical.band_index_for(value, scale_bounds)] += 1
    distribution = [
        {**band, "count": band_counts[band["index"]]}
        for band in clinical.describe_bands(scale_bounds)
    ]
    # "% no alvo" é a faixa Ideal (Normoglicemia) da escala ativa,
    # inclusiva nos dois extremos.
    in_target = band_counts[4]

    def _severity_counts(band_indexes):
        counts = {"Alerta": 0, "Crítico": 0, "Grave": 0, "Extremo": 0}
        for index in band_indexes:
            counts[distribution[index]["severity"]] += band_counts[index]
        counts["total"] = sum(counts.values())
        return counts

    alerts = {
        "hypoglycemia": _severity_counts(range(0, 4)),
        "hyperglycemia": _severity_counts(range(5, 9)),
    }

    days_with_measurements = len(trends)
    avg_measurements_per_day = (
        round(total_count / days_with_measurements, 1) if days_with_measurements else 0
    )
    avg_daily_glucose = (
        round(sum(r[1] for r in trends) / days_with_measurements, 1)
        if days_with_measurements
        else 0
    )

    return {
        "total": total_count, "avg_glucose": round(avg_glucose, 1),
        "days_with_measurements": days_with_measurements,
        "avg_measurements_per_day": avg_measurements_per_day,
        "avg_daily_glucose": avg_daily_glucose,
        "min_glucose": general[2], "max_glucose": general[3],
        "hba1c_estimated": hba1c, "is_diabetic": is_diabetic,
        "pct_in_target": round(in_target / total_count * 100) if total_count else 0,
        "in_target_count": in_target,
        "active_scale": {
            "id": active_scale["id"], "name": active_scale["name"],
            "kind": active_scale["kind"], "bounds": list(scale_bounds),
        },
        "alerts": alerts, "last_measurement": last,
        "by_type": [{"type": r[0], "count": r[1], "avg_glucose": round(r[2], 1), "min_glucose": r[3], "max_glucose": r[4]} for r in by_type],
        "trends": [{"period": r[0], "avg_glucose": round(r[1], 1), "count": r[2]} for r in trends],
        "distribution": distribution,
        "by_type_chart": [{"type": r[0], "values": _json_values(r[1]), "count": r[2],
                           "avg_glucose": round(r[3], 1), "min_glucose": r[4], "max_glucose": r[5]} for r in by_type_chart],
    }


def get_trends(filters=None, interval="daily"):
    filters = filters or {}
    period_formats = {
        "daily": "date",
        "weekly": "strftime('%Y-W%W', date)",
        "monthly": "strftime('%Y-%m', date)",
    }
    if interval not in period_formats:
        raise ValueError("Intervalo inválido. Use daily, weekly ou monthly.")

    where = "WHERE 1=1"
    params = []
    if filters.get("from"):
        where += " AND date >= ?"
        params.append(filters["from"])
    if filters.get("to"):
        where += " AND date <= ?"
        params.append(filters["to"])

    conn = get_conn()
    try:
        rows = conn.execute(
            f"""
            SELECT {period_formats[interval]} AS period,
                   AVG(glucose) AS avg_glucose, COUNT(*) AS count
            FROM measurements
            {where}
            GROUP BY period
            ORDER BY period
            """,
            params,
        ).fetchall()
    finally:
        conn.close()
    return [
        {"period": row[0], "avg_glucose": round(row[1], 1), "count": row[2]}
        for row in rows
    ]

# ===== EXCEL IMPORT =====
def _excel_to_date(value):
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (int, float)):
        return (datetime(1899, 12, 30) + timedelta(days=float(value))).date().isoformat()
    if isinstance(value, str) and value.strip():
        s = value.strip()
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(s, fmt).date().isoformat()
            except ValueError:
                continue
    raise ValueError(f"Data inválida: {value!r}")


def _excel_to_time(value):
    if isinstance(value, datetime):
        return value.strftime("%H:%M")
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, (int, float)):
        total = round((float(value) % 1) * 86400)
        h, rem = divmod(total, 3600)
        return f"{h:02d}:{rem // 60:02d}"
    if isinstance(value, str) and value.strip():
        s = value.strip()
        for fmt in ("%H:%M", "%H:%M:%S", "%H.%M", "%H:%M:%S.%f"):
            try:
                return datetime.strptime(s, fmt).strftime("%H:%M")
            except ValueError:
                continue
    raise ValueError(f"Hora inválida: {value!r}")


def import_from_excel(path):
    try:
        import openpyxl
    except ImportError as ex:
        raise RuntimeError("Biblioteca openpyxl não instalada (pip install openpyxl).") from ex
    if not os.path.exists(path):
        raise FileNotFoundError(f"Arquivo não encontrado: {path}")

    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        ws = wb["Medicoes"] if "Medicoes" in wb.sheetnames else wb[wb.sheetnames[0]]
        rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    if not rows:
        return {"imported": 0, "skipped": 0, "unknown_types": []}

    header = [str(c).strip().lower() if c is not None else "" for c in rows[0]]

    def col(*names, default):
        for i, h in enumerate(header):
            if h in names:
                return i
        return default

    date_i = col("data", "date", default=1)
    time_i = col("hora", "time", default=2)
    type_i = col("medicao", "medição", "medição", "tipo", "type", default=3)
    glucose_i = col("glicemia", "glicose", "glucose", default=4)
    notes_i = col("obs", "observacao", "observação", "observacoes", "observações", "notes", default=5)

    conn = get_conn()
    imported = skipped = 0
    unknown = set()
    try:
        type_map = {r[1]: r[0] for r in conn.execute("SELECT id, name FROM measurement_types").fetchall()}
        for row in rows[1:]:
            if not row:
                continue

            def cell(i):
                return row[i] if i is not None and i < len(row) else None

            date_raw = cell(date_i)
            glucose_raw = cell(glucose_i)
            if date_raw in (None, "") or glucose_raw in (None, ""):
                skipped += 1
                continue
            try:
                date_s = _excel_to_date(date_raw)
                time_s = _excel_to_time(cell(time_i))
                glucose = math.floor(float(glucose_raw) + 0.5)
            except (ValueError, TypeError):
                skipped += 1
                continue
            if not (GLUCOSE_MIN <= glucose <= GLUCOSE_MAX):
                skipped += 1
                continue

            type_name = str(cell(type_i)).strip() if cell(type_i) is not None else ""
            type_id = type_map.get(type_name)
            if type_id is None:
                unknown.add(type_name or "(vazio)")
                skipped += 1
                continue

            exists = conn.execute(
                "SELECT 1 FROM measurements WHERE date = ? AND substr(time, 1, 5) = ? AND type_id = ? AND glucose = ? LIMIT 1",
                (date_s, time_s, type_id, glucose),
            ).fetchone()
            if exists:
                skipped += 1
                continue

            conn.execute(
                "INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, datetime('now'))",
                (date_s, time_s, type_id, glucose, str(cell(notes_i) or ""), estimate_hba1c(glucose)),
            )
            imported += 1
        conn.commit()
    finally:
        conn.close()
    return {"imported": imported, "skipped": skipped, "unknown_types": sorted(unknown)}


# ===== UI =====
class SugarControlApp:
    def __init__(self, page: ft.Page):
        self.page = page
        self.page.title = "Sugar Control"
        self.page.theme_mode = ft.ThemeMode.LIGHT
        self.page.window.width = 1300
        self.page.window.height = 850
        self.page.padding = 0
        
        self.types = get_types()
        self.active_scale = get_active_scale()
        self.current_filters = {"from": None, "to": None}
        self.summary = None
        self.measurements = []
        self.measurements_total = 0
        self.measurement_offset = 0
        self.recent_measurements = []
        self.show_form = False
        self.tab_index = 0
        self.sort_by = "date"
        self.sort_direction = "desc"
        self.trend_interval = "daily"
        self.trend_chart_type = "line"
        self._pending_report_period = None
        self._pending_export_path = None
        self.save_picker = ft.FilePicker(on_result=self._on_save_result)
        self.open_picker = ft.FilePicker(on_result=self._on_open_result)
        self.excel_picker = ft.FilePicker(on_result=self._on_excel_result)
        self.page.services.append(self.save_picker)
        self.page.services.append(self.open_picker)
        self.page.services.append(self.excel_picker)

        self.build_ui()
        self.update_backup_menu()
        self.load_data()
    
    def build_ui(self):
        # Header
        self.backup_menu = ft.PopupMenuButton(
            icon=ft.Icons.BACKUP,
            tooltip="Backup / Restauração",
            items=[
                ft.PopupMenuItem(content="Criar Backup Agora", icon=ft.Icons.BACKUP, on_click=lambda e: self.create_backup()),
                ft.PopupMenuItem(content="Restaurar Backup...", icon=ft.Icons.RESTORE, on_click=lambda e: self.show_restore_dialog()),
                ft.PopupMenuItem(content="Exportar Backup...", icon=ft.Icons.DOWNLOAD, on_click=lambda e: self.export_backup()),
                ft.PopupMenuItem(content="Importar Backup...", icon=ft.Icons.UPLOAD, on_click=lambda e: self.import_backup()),
                ft.PopupMenuItem(content="Importar do Excel (.xlsm)...", icon=ft.Icons.TABLE_VIEW, on_click=lambda e: self.import_excel()),
                ft.PopupMenuItem(content="Emitir Relatório PDF...", icon=ft.Icons.PICTURE_AS_PDF, on_click=lambda e: self.show_report_dialog()),
                ft.PopupMenuItem(content="Abrir Pasta de Backups", icon=ft.Icons.FOLDER_OPEN, on_click=lambda e: self.open_backup_folder()),
                ft.PopupMenuItem(content="Configurar Pasta de Backup...", icon=ft.Icons.SETTINGS, on_click=lambda e: self.show_backup_folder_dialog()),
                ft.PopupMenuItem(),  # divider
                ft.PopupMenuItem(content=f"Banco: {get_db_size() // 1024} KB | Medições: {get_measurements_count()}", icon=ft.Icons.INFO),
            ]
        )
        
        self.header = ft.Container(
            content=ft.Row([
                ft.Text("Sugar Control", size=24, weight=ft.FontWeight.BOLD, color=ft.Colors.BLUE_800),
                ft.Container(expand=True),
                self.build_date_picker(),
                self.backup_menu,
                ft.FilledButton(
                    "+ Nova Medição", icon=ft.Icons.ADD, bgcolor=ft.Colors.BLUE_600, color=ft.Colors.WHITE,
                    on_click=lambda e: self.toggle_form()
                ),
            ], alignment=ft.MainAxisAlignment.SPACE_BETWEEN),
            padding=ft.Padding(20, 15, 20, 15),
            bgcolor=ft.Colors.WHITE,
            border=ft.Border(bottom=ft.BorderSide(1, ft.Colors.GREY_300)),
        )
        
        # Form (initially hidden)
        self.form_container = ft.Container(
            content=self.build_form(), visible=False, animate_opacity=300, animate_offset=300,
            offset=ft.Offset(0, -0.1)  # slight slide down
        )
        
        # Tab navigation
        self.tab_defs = [
            ("Visão Geral", ft.Icons.DASHBOARD),
            ("Todos os Lançamentos", ft.Icons.LIST),
            ("Tendências", ft.Icons.SHOW_CHART),
            ("Distribuição", ft.Icons.BAR_CHART),
            ("Por Tipo", ft.Icons.PIE_CHART),
            ("Configurações", ft.Icons.SETTINGS),
        ]
        self.tab_bar = ft.Row(spacing=5, scroll=ft.ScrollMode.AUTO)
        self.overview_container = self.build_overview()
        self.all_measurements_container = self.build_all_measurements()
        self.tab_content = ft.Container(content=self.overview_container, expand=True)
        self._render_tab_bar()
        
        self.page.add(
            ft.Column([
                self.header,
                self.form_container,
                ft.Divider(height=1),
                ft.Container(
                    content=ft.Column([self.tab_bar, self.tab_content], expand=True),
                    expand=True, padding=20,
                ),
                ft.Container(
                    content=ft.Text(MEDICAL_DISCLAIMER, size=11, color=ft.Colors.GREY_600),
                    padding=ft.Padding(20, 4, 20, 8),
                ),
            ], expand=True)
        )
    
    @staticmethod
    def _safe_update(control):
        if control is None:
            return
        try:
            if control.page is not None:
                control.update()
        except RuntimeError:
            pass

    def _set_masked_value(self, field, value):
        val = value or ""
        field.value = val
        field.error = None
        if isinstance(field.data, dict):
            field.data["last"] = val

    def _make_masked_field(
        self,
        label,
        hint_text,
        initial_value,
        mask_fn,
        validator_fn,
        width=150,
        dense=False,
        required=True,
        on_valid_change=None,
    ):
        state = {"last": initial_value or ""}
        field = ft.TextField(
            label=label,
            hint_text=hint_text,
            value=state["last"],
            width=width,
            dense=dense,
            keyboard_type=ft.KeyboardType.DATETIME,
            data=state,
        )

        def handle_change(_e):
            prev = state["last"]
            raw = field.value or ""
            new_val, err, blocked = mask_fn(prev, raw)
            if blocked:
                field.value = prev
                field.error = err
                field.selection = ft.TextSelection(base_offset=len(prev), extent_offset=len(prev))
                self._safe_update(field)
                self._toast(err, ft.Colors.RED)
                return

            state["last"] = new_val
            field.value = new_val
            field.error = None
            if new_val != raw:
                field.selection = ft.TextSelection(base_offset=len(new_val), extent_offset=len(new_val))
            self._safe_update(field)
            if on_valid_change is not None:
                on_valid_change(new_val)

        def handle_blur(_e):
            val = (field.value or "").strip()
            if not val and not required:
                if field.error:
                    field.error = None
                    self._safe_update(field)
                return
            try:
                validator_fn(val)
                if field.error:
                    field.error = None
                    self._safe_update(field)
            except ValueError as ex:
                field.error = str(ex)
                self._safe_update(field)
                self._toast(str(ex), ft.Colors.RED)

        field.on_change = handle_change
        field.on_blur = handle_blur
        return field

    def build_date_picker(self):
        self.date_single = self._make_masked_field(
            label="Dia (1 dia)",
            hint_text="dd/mm/aaaa",
            initial_value="",
            mask_fn=apply_date_mask,
            validator_fn=parse_date_br_to_iso,
            width=145,
            dense=True,
            required=False,
            on_valid_change=self.on_single_date_change,
        )
        self.date_from = self._make_masked_field(
            label="De",
            hint_text="dd/mm/aaaa",
            initial_value="",
            mask_fn=apply_date_mask,
            validator_fn=parse_date_br_to_iso,
            width=135,
            dense=True,
            required=False,
            on_valid_change=lambda _v: self.on_date_change(),
        )
        self.date_to = self._make_masked_field(
            label="Até",
            hint_text="dd/mm/aaaa",
            initial_value="",
            mask_fn=apply_date_mask,
            validator_fn=parse_date_br_to_iso,
            width=135,
            dense=True,
            required=False,
            on_valid_change=lambda _v: self.on_date_change(),
        )

        presets = ft.Row([
            ft.TextButton("Hoje", on_click=lambda e: self.set_preset_today()),
            ft.TextButton("7d", on_click=lambda e: self.set_preset(7)),
            ft.TextButton("30d", on_click=lambda e: self.set_preset(30)),
            ft.TextButton("90d", on_click=lambda e: self.set_preset(90)),
            ft.TextButton("Mês", on_click=lambda e: self.set_preset_month()),
            ft.TextButton("Limpar", on_click=lambda e: self.clear_date_filters()),
        ], spacing=2)

        return ft.Column([
            ft.Row([self.date_single, self.date_from, self.date_to], spacing=8),
            presets,
        ], spacing=4, tight=True)

    def build_form(self):
        self.form_date = self._make_masked_field(
            label="Data",
            hint_text="dd/mm/aaaa",
            initial_value=date.today().strftime("%d/%m/%Y"),
            mask_fn=apply_date_mask,
            validator_fn=parse_date_br_to_iso,
            width=170,
            required=True,
        )
        self.form_time = self._make_masked_field(
            label="Hora",
            hint_text="HH:mm",
            initial_value=datetime.now().strftime("%H:%M"),
            mask_fn=apply_time_mask,
            validator_fn=validate_time_hhmm,
            width=130,
            required=True,
        )
        self.form_type = ft.Dropdown(
            label="Tipo", width=200,
            options=[ft.DropdownOption(key=t["name"], text=t["name"]) for t in self.types],
            value=self.types[0]["name"]
        )
        self.form_glucose = ft.TextField(label="Glicemia (mg/dL)", width=150, 
                                          input_filter=ft.NumbersOnlyInputFilter())
        self.form_notes = ft.TextField(label="Observações", multiline=True, min_lines=2, max_lines=3, expand=True)
        
        return ft.Card(
            content=ft.Container(
                content=ft.Column([
                    ft.Row([
                        ft.Text("Nova Medição", size=18, weight=ft.FontWeight.BOLD),
                        ft.Container(expand=True),
                        ft.IconButton(icon=ft.Icons.CLOSE, on_click=lambda e: self.toggle_form()),
                    ]),
                    ft.Divider(),
                    ft.Row([self.form_date, self.form_time], spacing=10),
                    ft.Row([self.form_type], spacing=10),
                    ft.Row([self.form_glucose], spacing=10),
                    ft.Row([self.form_notes], spacing=10),
                    ft.Row([
                        ft.Container(expand=True),
                        ft.FilledButton("Salvar", icon=ft.Icons.SAVE, 
                                          on_click=self.save_measurement, bgcolor=ft.Colors.BLUE_600, color=ft.Colors.WHITE),
                    ], alignment=ft.MainAxisAlignment.END),
                ], spacing=10, tight=True),
                padding=20,
            ), elevation=4
        )
    
    def build_overview(self):
        self.summary_cards = ft.Row(spacing=15, wrap=True)
        self.recent_measurements_list = ft.ListView(expand=True, spacing=8, padding=10)
        return ft.Column([
            self.summary_cards,
            ft.Divider(),
            ft.Text("Últimas 5 medições", size=16, weight=ft.FontWeight.BOLD),
            self.recent_measurements_list,
        ], expand=True)

    def build_all_measurements(self):
        self.measurements_list = ft.ListView(expand=True, spacing=8, padding=10)
        self.sort_dropdown = ft.Dropdown(
            label="Ordenar por",
            value="date_desc",
            width=190,
            options=[
                ft.DropdownOption(key="date_desc", text="Data mais recente"),
                ft.DropdownOption(key="date_asc", text="Data mais antiga"),
                ft.DropdownOption(key="type_asc", text="Tipo A → Z"),
                ft.DropdownOption(key="glucose_desc", text="Maior glicemia"),
                ft.DropdownOption(key="glucose_asc", text="Menor glicemia"),
            ],
            on_select=lambda e: self.on_sort_change(e.control.value),
        )
        self.measurements_page_label = ft.Text()
        self.previous_page_button = ft.IconButton(
            icon=ft.Icons.CHEVRON_LEFT,
            tooltip="Página anterior",
            on_click=lambda e: self.change_measurement_page(-1),
        )
        self.next_page_button = ft.IconButton(
            icon=ft.Icons.CHEVRON_RIGHT,
            tooltip="Próxima página",
            on_click=lambda e: self.change_measurement_page(1),
        )
        return ft.Column([
            ft.Row([
                ft.Text("Todos os lançamentos", size=18, weight=ft.FontWeight.BOLD),
                self.sort_dropdown,
            ], alignment=ft.MainAxisAlignment.SPACE_BETWEEN),
            self.measurements_list,
            ft.Row([
                self.measurements_page_label,
                ft.Row([
                    self.previous_page_button,
                    self.next_page_button,
                ], spacing=0),
            ], alignment=ft.MainAxisAlignment.SPACE_BETWEEN),
        ], expand=True)
    
    def _toast(self, text, color):
        if getattr(self, "page", None):
            self.page.show_dialog(ft.SnackBar(ft.Text(text), bgcolor=color, duration=2800))

    def _render_tab_bar(self):
        controls = []
        for i, (label, icon) in enumerate(self.tab_defs):
            if i == self.tab_index:
                controls.append(ft.FilledButton(
                    label, icon=icon, bgcolor=ft.Colors.BLUE_600, color=ft.Colors.WHITE,
                    on_click=lambda e, idx=i: self._select_tab(idx),
                ))
            else:
                controls.append(ft.TextButton(
                    label, icon=icon,
                    on_click=lambda e, idx=i: self._select_tab(idx),
                ))
        self.tab_bar.controls = controls

    def _select_tab(self, idx):
        self.tab_index = idx
        self._render_tab_bar()
        self._refresh_tab_content()
        self.tab_bar.update()
        self.tab_content.update()

    def _refresh_tab_content(self):
        if self.tab_index == 1:
            self.tab_content.content = self.all_measurements_container
        elif self.tab_index == 2:
            self.tab_content.content = self.build_trends_chart()
        elif self.tab_index == 3:
            self.tab_content.content = self.build_distribution_chart()
        elif self.tab_index == 4:
            self.tab_content.content = self.build_by_type_chart()
        elif self.tab_index == 5:
            self.tab_content.content = self.build_settings()
        else:
            self.tab_content.content = self.overview_container

    def build_trends_chart(self):
        interval_dropdown = ft.Dropdown(
            label="Agrupar por",
            value=self.trend_interval,
            width=180,
            options=[
                ft.DropdownOption(key="daily", text="Diário"),
                ft.DropdownOption(key="weekly", text="Semanal"),
                ft.DropdownOption(key="monthly", text="Mensal"),
            ],
            on_select=lambda e: self.on_trend_options_change(
                interval=e.control.value
            ),
        )
        chart_type_dropdown = ft.Dropdown(
            label="Tipo de gráfico",
            value=self.trend_chart_type,
            width=180,
            options=[
                ft.DropdownOption(key="line", text="Linha"),
                ft.DropdownOption(key="bar", text="Barras"),
            ],
            on_select=lambda e: self.on_trend_options_change(
                chart_type=e.control.value
            ),
        )
        data = get_trends(self.current_filters, self.trend_interval)
        if not data:
            chart = ft.Container(
                content=ft.Text("Sem dados para o período selecionado."),
                alignment=ft.Alignment.CENTER,
                expand=True,
            )
        else:
            labels = self._trend_axis_labels(data)
            values = [item["avg_glucose"] for item in data]
            max_y, left_axis = self._build_left_axis(values)
            chart_axis = ChartAxis(labels=labels, label_size=36)
            if self.trend_chart_type == "bar":
                chart = BarChart(
                    groups=[
                        BarChartGroup(
                            x=index,
                            rods=[
                                BarChartRod(
                                    to_y=value,
                                    color=ft.Colors.BLUE_500,
                                    tooltip=(
                                        f'{item["period"]}: {value:.1f} mg/dL'
                                    ),
                                )
                            ],
                        )
                        for index, (item, value) in enumerate(zip(data, values))
                    ],
                    bottom_axis=chart_axis,
                    left_axis=left_axis,
                    min_y=0,
                    max_y=max_y,
                    horizontal_grid_lines=None,
                    height=350,
                    expand=True,
                )
            else:
                chart = LineChart(
                    data_series=[
                        LineChartData(
                            points=[
                                LineChartDataPoint(
                                    x=index,
                                    y=value,
                                    tooltip=(
                                        f'{item["period"]}: {value:.1f} mg/dL'
                                    ),
                                )
                                for index, (item, value) in enumerate(
                                    zip(data, values)
                                )
                            ],
                            color=ft.Colors.BLUE_500,
                            curved=True,
                            point=True,
                        )
                    ],
                    bottom_axis=chart_axis,
                    left_axis=left_axis,
                    min_x=0,
                    max_x=max(len(data) - 1, 1),
                    min_y=0,
                    max_y=max_y,
                    height=350,
                    expand=True,
                )

        return ft.Column([
            ft.Row([interval_dropdown, chart_type_dropdown], wrap=True),
            chart,
        ], expand=True, spacing=12)

    @staticmethod
    def _build_left_axis(values):
        raw_max = max(values) * 1.15 if values else 100
        if raw_max <= 0:
            raw_max = 100
        if raw_max <= 100:
            step = 20
        elif raw_max <= 250:
            step = 50
        else:
            step = 100
        max_y = max(step, math.ceil(raw_max / step) * step)
        ticks = list(range(0, int(max_y) + 1, step))
        axis_labels = [
            ChartAxisLabel(
                value=tick,
                label=ft.Container(
                    content=ft.Text(
                        f"{tick}",
                        size=11,
                        no_wrap=True,
                        max_lines=1,
                        text_align=ft.TextAlign.RIGHT,
                        color=ft.Colors.GREY_700,
                    ),
                    alignment=ft.Alignment.CENTER_RIGHT,
                    padding=ft.Padding(0, 0, 6, 0),
                ),
            )
            for tick in ticks
        ]
        return max_y, ChartAxis(
            labels=axis_labels,
            label_size=56,
            label_spacing=step,
            show_min=True,
            show_max=True,
        )

    @staticmethod
    def _trend_axis_labels(data):
        stride = max(1, (len(data) + 9) // 10)
        indices = list(range(0, len(data), stride))
        if len(data) > 1 and indices[-1] != len(data) - 1:
            indices.append(len(data) - 1)
        return [
            ChartAxisLabel(value=index, label=data[index]["period"])
            for index in indices
        ]

    def on_trend_options_change(self, interval=None, chart_type=None):
        if interval is not None:
            self.trend_interval = interval
        if chart_type is not None:
            self.trend_chart_type = chart_type
        self._refresh_tab_content()
        self.tab_content.update()

    def change_measurement_page(self, direction):
        next_offset = self.measurement_offset + direction * MEASUREMENTS_PAGE_SIZE
        if 0 <= next_offset < self.measurements_total:
            self.measurement_offset = next_offset
            self.load_data()

    def build_distribution_chart(self):
        if not self.summary: return ft.Text("Sem dados")
        data = self.summary.get("distribution", [])
        if not data: return ft.Text("Sem dados")

        # As 9 faixas da escala ativa, com rótulo médico, intervalo e cor
        # da escala. Sem agrupamento: a lista vertical comporta as 9 linhas.
        max_c = max(d["count"] for d in data) or 1
        rows = []
        for d in data:
            w = max(4, int(d["count"] / max_c * 420)) if d["count"] else 4
            rows.append(ft.Row([
                ft.Text(f'{d["label"]} ({d["range"]})', width=280, size=12,
                        weight=ft.FontWeight.BOLD),
                ft.Container(width=w, height=24, bgcolor=d.get("color", ft.Colors.GREY), border_radius=4),
                ft.Text(str(d["count"]), size=12, color=ft.Colors.GREY_700),
            ], spacing=10, vertical_alignment=ft.CrossAxisAlignment.CENTER))

        return ft.Container(
            content=ft.Column(rows, spacing=10, scroll=ft.ScrollMode.AUTO),
            height=340, padding=10,
        )

    def build_by_type_chart(self):
        if not self.summary: return ft.Text("Sem dados")
        data = self.summary.get("by_type_chart", [])
        if not data: return ft.Text("Sem dados")

        colors = ["#2563eb", "#4f46e5", "#16a34a", "#059669", "#059669", "#ca8a04", "#ea580c", "#9333ea", "#6b7280", "#475569"]
        max_v = max(d["avg_glucose"] for d in data) or 1
        rows = []
        for i, d in enumerate(data):
            w = max(4, int(d["avg_glucose"] / max_v * 420))
            rows.append(ft.Row([
                ft.Text(d["type"], width=150, size=12, weight=ft.FontWeight.BOLD),
                ft.Container(width=w, height=24, bgcolor=colors[i % len(colors)], border_radius=4),
                ft.Text(f'{d["avg_glucose"]:.0f} mg/dL', size=12, color=ft.Colors.GREY_700),
            ], spacing=10, vertical_alignment=ft.CrossAxisAlignment.CENTER))

        return ft.Container(
            content=ft.Column(rows, spacing=10, scroll=ft.ScrollMode.AUTO),
            height=340, padding=10,
        )
    
    def load_data(self):
        self.active_scale = get_active_scale()
        self.summary = get_summary(self.current_filters)
        self.recent_measurements, _ = get_measurements({
            **self.current_filters,
            "limit": RECENT_MEASUREMENTS_LIMIT,
            "sort": "desc",
            "sort_by": "date",
        })
        query = {
            **self.current_filters,
            "limit": MEASUREMENTS_PAGE_SIZE,
            "offset": self.measurement_offset,
            "sort": self.sort_direction,
            "sort_by": self.sort_by,
        }
        self.measurements, self.measurements_total = get_measurements(query)
        if self.measurement_offset >= self.measurements_total and self.measurement_offset:
            self.measurement_offset = max(
                0,
                ((self.measurements_total - 1) // MEASUREMENTS_PAGE_SIZE)
                * MEASUREMENTS_PAGE_SIZE,
            )
            query["offset"] = self.measurement_offset
            self.measurements, self.measurements_total = get_measurements(query)
        self.refresh_ui()
    
    def refresh_ui(self):
        if not self.summary: return
        s = self.summary
        
        # Summary cards
        cards = [
            self.metric_card("Total", str(s["total"])),
            self.metric_card("Média", f'{s["avg_glucose"]} mg/dL'),
            self.metric_card("Dias com Medições", str(s.get("days_with_measurements", 0))),
            self.metric_card("Média Medições/Dia", f'{s.get("avg_measurements_per_day", 0)}'),
            self.metric_card(
                "Média Glicemia/Dia",
                f'{s.get("avg_daily_glucose", 0)} mg/dL',
                subtitle="Média das médias diárias",
            ),
            self.metric_card("HbA1c", f'{s["hba1c_estimated"]}%' if s["hba1c_estimated"] else "—", 
                            subtitle=f"{'Diabético' if s['is_diabetic'] else 'Normal'}" if s["hba1c_estimated"] else None),
            self.metric_card(
                "% no Alvo", f'{s["pct_in_target"]}%',
                subtitle=f'Escala ativa: {s["active_scale"]["name"]}',
            ),
        ]
        alerts = s["alerts"]
        hypo, hyper = alerts["hypoglycemia"], alerts["hyperglycemia"]
        cards.append(self.metric_card(
            "Alertas",
            f'⚠️ Hipo {hypo["total"]} | ⬆️ Hiper {hyper["total"]}',
            subtitle=(
                f'Alerta {hypo["Alerta"] + hyper["Alerta"]} · '
                f'Crítico {hypo["Crítico"] + hyper["Crítico"]} · '
                f'Grave {hypo["Grave"] + hyper["Grave"]} · '
                f'Extremo {hypo["Extremo"] + hyper["Extremo"]}'
            ),
        ))
        
        self.summary_cards.controls = [self.card(c) for c in cards]
        
        # Measurements list
        self.recent_measurements_list.controls = [
            self.measurement_card(m) for m in self.recent_measurements
        ] or [ft.Text("Nenhuma medição encontrada no período selecionado.")]
        self.measurements_list.controls = [
            self.measurement_card(m) for m in self.measurements
        ] or [ft.Text("Nenhuma medição encontrada no período selecionado.")]
        page_start = self.measurement_offset + 1 if self.measurements_total else 0
        page_end = min(
            self.measurement_offset + len(self.measurements),
            self.measurements_total,
        )
        self.measurements_page_label.value = (
            f"Exibindo {page_start}–{page_end} de {self.measurements_total}"
        )
        self.previous_page_button.disabled = self.measurement_offset == 0
        self.next_page_button.disabled = (
            self.measurement_offset + MEASUREMENTS_PAGE_SIZE
            >= self.measurements_total
        )
        
        # Refresh content of the currently visible tab
        self._refresh_tab_content()

        self.update_backup_menu()
        self.page.update()
    
    def metric_card(self, title, value, subtitle=None):
        return {"title": title, "value": value, "subtitle": subtitle}
    
    def card(self, data):
        return ft.Card(
            content=ft.Container(
                content=ft.Column([
                    ft.Text(data["title"], size=12, color=ft.Colors.GREY_600),
                    ft.Text(data["value"], size=24, weight=ft.FontWeight.BOLD),
                    ft.Text(data["subtitle"], size=11, color=ft.Colors.GREY_500) if data.get("subtitle") else ft.Container(),
                ], spacing=4, tight=True),
                padding=16, width=265,
            ), elevation=2
        )
    
    def _active_band(self, glucose):
        scale = getattr(self, "active_scale", None) or get_active_scale()
        return clinical.classify(glucose, scale["bounds"])

    def measurement_card(self, m):
        color = self._active_band(m["glucose"])["color"]
        return ft.Card(
            content=ft.Container(
                content=ft.Row([
                    ft.Container(
                        content=ft.Text(m["type"], size=11, weight=ft.FontWeight.BOLD, color=ft.Colors.WHITE),
                        bgcolor=ft.Colors.BLUE_600, padding=ft.Padding(8, 4, 8, 4), border_radius=12,
                    ),
                    ft.Column([
                        ft.Text(f'{format_date_br(m["date"])} {m["time"][:5]}', size=14, weight=ft.FontWeight.BOLD),
                        ft.Text(f'HbA1c est: {m["hba1c_estimated"]}%', size=11, color=ft.Colors.GREY_600),
                    ], spacing=2, expand=True),
                    ft.Column([
                        ft.Text(f'{m["glucose"]} mg/dL', size=20, weight=ft.FontWeight.BOLD, color=color),
                        ft.Text(self.glucose_label(m["glucose"]), size=10, color=color),
                    ], alignment=ft.CrossAxisAlignment.END, horizontal_alignment=ft.CrossAxisAlignment.END),
                    ft.Row([
                        ft.IconButton(
                            icon=ft.Icons.EDIT,
                            icon_color=ft.Colors.BLUE_600,
                            on_click=lambda e, item=m: self.edit_measurement(item),
                            tooltip="Editar",
                        ),
                        ft.IconButton(
                            icon=ft.Icons.DELETE,
                            icon_color=ft.Colors.RED_400,
                            on_click=lambda e, id=m["id"]: self.delete_m(id),
                            tooltip="Excluir",
                        ),
                    ], spacing=2),
                ], alignment=ft.MainAxisAlignment.SPACE_BETWEEN),
                padding=15,
            )
        )
    
    def glucose_label(self, g):
        return self._active_band(g)["label"]
    
    # ===== SETTINGS: SCALES / BACKUPS / PDF =====
    def _scale_preview_controls(self, bounds):
        rows = []
        for band in clinical.describe_bands(bounds):
            rows.append(ft.Row([
                ft.Container(width=14, height=14, bgcolor=band["color"], border_radius=3),
                ft.Text(band["label"], size=12, width=230),
                ft.Text(band["severity"], size=12, width=70, color=ft.Colors.GREY_700),
                ft.Text(f'{band["range"]} mg/dL', size=12, color=ft.Colors.GREY_700),
            ], spacing=8))
        return rows

    def _settings_section(self, title, controls):
        return ft.Card(
            content=ft.Container(
                content=ft.Column(
                    [ft.Text(title, size=18, weight=ft.FontWeight.BOLD), ft.Divider()]
                    + controls,
                    spacing=10, tight=True,
                ),
                padding=20,
            ),
            elevation=2,
        )

    def build_settings(self):
        scales = list_scales()
        active = next((s for s in scales if s["is_active"]), scales[0])
        self.active_scale = active

        scale_controls = [
            ft.Text(f'Escala ativa: {active["name"]}', size=14, weight=ft.FontWeight.BOLD),
            ft.Text(
                "A escala ativa classifica os cartões de medição e os comentários "
                "do relatório PDF. A padrão médica é fixa; as personalizáveis "
                "podem ser criadas, editadas, duplicadas e excluídas.",
                size=12, color=ft.Colors.GREY_700,
            ),
            ft.FilledButton(
                "Nova escala personalizável", icon=ft.Icons.ADD,
                bgcolor=ft.Colors.BLUE_600, color=ft.Colors.WHITE,
                on_click=lambda e: self.show_scale_editor(),
            ),
        ]
        for scale in scales:
            is_standard = scale["kind"] == "standard"
            kind_label = "Padrão médica (fixa)" if is_standard else "Personalizável"
            if scale["is_active"]:
                kind_label += " · ATIVA"
            scale_controls.append(ft.Container(
                content=ft.Column([
                    ft.Row([
                        ft.Text(scale["name"], size=15, weight=ft.FontWeight.BOLD),
                        ft.Text(kind_label, size=12, color=ft.Colors.GREY_600),
                    ], spacing=10),
                    ft.Column(self._scale_preview_controls(scale["bounds"]), spacing=3, tight=True),
                    ft.Row([
                        ft.TextButton(
                            "Ativar", icon=ft.Icons.CHECK_CIRCLE,
                            disabled=scale["is_active"],
                            on_click=lambda e, sid=scale["id"]: self.activate_scale_ui(sid),
                        ),
                        ft.TextButton(
                            "Editar", icon=ft.Icons.EDIT, disabled=is_standard,
                            on_click=lambda e, s=scale: self.show_scale_editor(s),
                        ),
                        ft.TextButton(
                            "Duplicar", icon=ft.Icons.CONTENT_COPY,
                            on_click=lambda e, s=scale: self.show_duplicate_scale_dialog(s),
                        ),
                        ft.TextButton(
                            "Repor base", icon=ft.Icons.RESTART_ALT, disabled=is_standard,
                            on_click=lambda e, s=scale: self.confirm_reset_scale(s),
                        ),
                        ft.TextButton(
                            "Excluir", icon=ft.Icons.DELETE,
                            disabled=is_standard or scale["is_active"],
                            on_click=lambda e, s=scale: self.confirm_delete_scale(s),
                        ),
                    ], spacing=4, wrap=True),
                ], spacing=8, tight=True),
                padding=12,
                border=ft.Border.all(1, ft.Colors.GREY_300),
                border_radius=8,
            ))

        backups = list_backups()
        backup_controls = [
            ft.Text(f"Pasta de backups: {get_backup_dir()}", size=12, color=ft.Colors.GREY_700),
            ft.Text(
                f"Banco: {get_db_size() // 1024} KB | Medições: {get_measurements_count()} | "
                f"Backups guardados: {len(backups)} (máx. {MAX_BACKUPS})",
                size=12, color=ft.Colors.GREY_700,
            ),
            ft.Row([
                ft.FilledButton("Criar backup agora", icon=ft.Icons.BACKUP,
                                on_click=lambda e: self.create_backup()),
                ft.TextButton("Restaurar...", icon=ft.Icons.RESTORE,
                              on_click=lambda e: self.show_restore_dialog()),
                ft.TextButton("Exportar...", icon=ft.Icons.DOWNLOAD,
                              on_click=lambda e: self.export_backup()),
                ft.TextButton("Importar...", icon=ft.Icons.UPLOAD,
                              on_click=lambda e: self.import_backup()),
                ft.TextButton("Abrir pasta", icon=ft.Icons.FOLDER_OPEN,
                              on_click=lambda e: self.open_backup_folder()),
                ft.TextButton("Configurar pasta...", icon=ft.Icons.SETTINGS,
                              on_click=lambda e: self.show_backup_folder_dialog()),
            ], spacing=4, wrap=True),
        ]
        for backup in backups[:5]:
            backup_controls.append(ft.Text(
                f"{backup['name']} ({backup['size'] // 1024} KB) - "
                f"{backup['mtime'].strftime('%d/%m/%Y %H:%M')}",
                size=12, color=ft.Colors.GREY_600,
            ))

        pdf_controls = [
            ft.Text(
                "Relatórios com os comentários classificados pela escala ativa.",
                size=12, color=ft.Colors.GREY_700,
            ),
            ft.Row([
                ft.FilledButton("Relatório da semana (PDF)", icon=ft.Icons.PICTURE_AS_PDF,
                                on_click=lambda e: self._choose_report_period("week")),
                ft.FilledButton("Relatório do mês (PDF)", icon=ft.Icons.PICTURE_AS_PDF,
                                on_click=lambda e: self._choose_report_period("month")),
                ft.TextButton("Escolher período...", icon=ft.Icons.DATE_RANGE,
                              on_click=lambda e: self.show_report_dialog()),
            ], spacing=8, wrap=True),
        ]

        return ft.Column([
            self._settings_section("Escalas de classificação", scale_controls),
            self._settings_section("Backups", backup_controls),
            self._settings_section("Relatórios PDF", pdf_controls),
        ], spacing=16, scroll=ft.ScrollMode.AUTO, expand=True)

    def _after_scale_change(self, message):
        self.active_scale = get_active_scale()
        self.load_data()
        self._toast(message, ft.Colors.GREEN)

    def activate_scale_ui(self, scale_id):
        try:
            scale = activate_scale(scale_id)
            self._after_scale_change(f'Escala ativa: {scale["name"]}')
        except Exception as ex:
            self._toast(str(ex), ft.Colors.RED)

    def _confirm_dialog(self, title, text, action_label, on_confirm):
        def confirm(_e):
            self.page.pop_dialog()
            on_confirm()

        dlg = ft.AlertDialog(
            title=ft.Text(title),
            content=ft.Text(text),
            actions=[
                ft.TextButton("Cancelar", on_click=lambda _e: self.page.pop_dialog()),
                ft.FilledButton(action_label, on_click=confirm, bgcolor=ft.Colors.RED),
            ],
            actions_alignment=ft.MainAxisAlignment.END,
        )
        self.page.show_dialog(dlg)
        return dlg

    def confirm_delete_scale(self, scale):
        def do_delete():
            try:
                delete_scale(scale["id"])
                self._after_scale_change(f'Escala excluída: {scale["name"]}')
            except Exception as ex:
                self._toast(str(ex), ft.Colors.RED)

        self._confirm_dialog(
            "Excluir escala",
            f'Excluir a escala "{scale["name"]}"? Esta ação não pode ser desfeita.',
            "Excluir", do_delete,
        )

    def confirm_reset_scale(self, scale):
        def do_reset():
            try:
                reset_scale(scale["id"])
                self._after_scale_change(f'Valores base repostos: {scale["name"]}')
            except Exception as ex:
                self._toast(str(ex), ft.Colors.RED)

        self._confirm_dialog(
            "Repor valores base",
            f'Repor os intervalos base na escala "{scale["name"]}"?',
            "Repor", do_reset,
        )

    def show_duplicate_scale_dialog(self, scale):
        name_field = ft.TextField(
            label="Nome da nova escala", value=f'Cópia de {scale["name"]}', expand=True,
        )

        def save(_e):
            try:
                new_scale = duplicate_scale(scale["id"], name_field.value)
                self.page.pop_dialog()
                self._after_scale_change(f'Escala criada: {new_scale["name"]}')
            except Exception as ex:
                self._toast(str(ex), ft.Colors.RED)

        dlg = ft.AlertDialog(
            title=ft.Text("Duplicar escala"),
            content=name_field,
            actions=[
                ft.TextButton("Cancelar", on_click=lambda _e: self.page.pop_dialog()),
                ft.FilledButton("Duplicar", on_click=save),
            ],
            actions_alignment=ft.MainAxisAlignment.END,
        )
        self.page.show_dialog(dlg)
        return dlg

    def _build_scale_editor_dialog(self, scale=None):
        is_new = scale is None
        bounds = list(clinical.BASE_CUSTOM_BOUNDS if is_new else scale["bounds"])
        name_field = ft.TextField(
            label="Nome da escala",
            value="" if is_new else scale["name"],
            hint_text="Ex.: A minha escala",
            expand=True,
        )
        boundary_labels = [
            "Extremo → Grave (baixo)",
            "Grave → Crítico (baixo)",
            "Crítico → Alerta (baixo)",
            "Alerta → Ideal (mínimo ideal)",
            "Ideal → Alerta (máximo ideal)",
            "Alerta → Crítico (alto)",
            "Crítico → Grave (alto)",
            "Grave → Extremo (alto)",
        ]
        boundary_fields = [
            ft.TextField(
                label=label, value=str(value), width=230,
                input_filter=ft.NumbersOnlyInputFilter(),
                suffix=ft.Text("mg/dL"),
            )
            for label, value in zip(boundary_labels, bounds)
        ]
        preview = ft.Column(self._scale_preview_controls(bounds), spacing=3, tight=True)
        error_text = ft.Text("", size=12, color=ft.Colors.RED)

        def read_bounds():
            values = []
            for field in boundary_fields:
                raw = (field.value or "").strip()
                if not raw:
                    raise ValueError("Preencha todos os limites da escala.")
                values.append(int(raw))
            return clinical.validate_bounds(values)

        def refresh_preview(_e=None):
            try:
                preview.controls = self._scale_preview_controls(read_bounds())
                error_text.value = ""
            except Exception as ex:
                error_text.value = str(ex)
            self._safe_update(preview)
            self._safe_update(error_text)

        for field in boundary_fields:
            field.on_change = refresh_preview

        def save(_e):
            try:
                new_bounds = read_bounds()
                if is_new:
                    saved = create_scale(name_field.value, new_bounds)
                else:
                    saved = update_scale(scale["id"], name=name_field.value, bounds=new_bounds)
                self.page.pop_dialog()
                self._after_scale_change(f'Escala salva: {saved["name"]}')
            except Exception as ex:
                error_text.value = str(ex)
                self._safe_update(error_text)
                self._toast(str(ex), ft.Colors.RED)

        content = ft.Column([
            name_field,
            ft.Text(
                "Limites crescentes entre faixas (mg/dL). A faixa Ideal é inclusiva "
                "nos dois extremos; as restantes seguem os rótulos médicos.",
                size=12, color=ft.Colors.GREY_700,
            ),
            ft.Row(boundary_fields, spacing=10, wrap=True),
            error_text,
            ft.Text("Pré-visualização", size=14, weight=ft.FontWeight.BOLD),
            preview,
        ], spacing=10, tight=True, scroll=ft.ScrollMode.AUTO)

        return ft.AlertDialog(
            title=ft.Text("Nova escala personalizável" if is_new else "Editar escala"),
            content=content,
            actions=[
                ft.TextButton("Cancelar", on_click=lambda _e: self.page.pop_dialog()),
                ft.TextButton("Pré-visualizar", on_click=refresh_preview),
                ft.FilledButton("Salvar", on_click=save),
            ],
            actions_alignment=ft.MainAxisAlignment.END,
        )

    def show_scale_editor(self, scale=None):
        dlg = self._build_scale_editor_dialog(scale)
        self.page.show_dialog(dlg)
        return dlg

    # Events
    def on_sort_change(self, value):
        if value == "date_desc":
            self.sort_by, self.sort_direction = "date", "desc"
        elif value == "date_asc":
            self.sort_by, self.sort_direction = "date", "asc"
        elif value == "type_asc":
            self.sort_by, self.sort_direction = "type", "asc"
        elif value == "glucose_desc":
            self.sort_by, self.sort_direction = "glucose", "desc"
        else:
            self.sort_by, self.sort_direction = "glucose", "asc"
        self.measurement_offset = 0
        self.load_data()

    def on_single_date_change(self, raw_value=None):
        val = (self.date_single.value if raw_value is None else raw_value or "").strip()
        if not val:
            if not (self.date_from.value or "").strip() and not (self.date_to.value or "").strip():
                self.current_filters["from"] = None
                self.current_filters["to"] = None
                self.measurement_offset = 0
                self.load_data()
            else:
                self.on_date_change()
            return
        if len(val) < 10:
            return
        try:
            iso = parse_date_br_to_iso(val)
        except ValueError as ex:
            self.date_single.error = str(ex)
            self._safe_update(self.date_single)
            self._toast(str(ex), ft.Colors.RED)
            return
        self._set_masked_value(self.date_from, "")
        self._set_masked_value(self.date_to, "")
        self._safe_update(self.date_from)
        self._safe_update(self.date_to)
        self.current_filters["from"] = iso
        self.current_filters["to"] = iso
        self.measurement_offset = 0
        self.load_data()

    def on_date_change(self):
        from_raw = (self.date_from.value or "").strip()
        to_raw = (self.date_to.value or "").strip()
        if (from_raw and len(from_raw) < 10) or (to_raw and len(to_raw) < 10):
            return
        try:
            from_iso = parse_date_br_to_iso(from_raw) if from_raw else None
        except ValueError as ex:
            self.date_from.error = str(ex)
            self._safe_update(self.date_from)
            self._toast(str(ex), ft.Colors.RED)
            return
        try:
            to_iso = parse_date_br_to_iso(to_raw) if to_raw else None
        except ValueError as ex:
            self.date_to.error = str(ex)
            self._safe_update(self.date_to)
            self._toast(str(ex), ft.Colors.RED)
            return
        if from_iso and to_iso and from_iso > to_iso:
            msg = "A data inicial ('De') não pode ser posterior à data final ('Até')."
            self.date_from.error = "Data inicial > final"
            self._safe_update(self.date_from)
            self._toast(msg, ft.Colors.RED)
            return

        if from_iso or to_iso:
            self._set_masked_value(self.date_single, "")
            self._safe_update(self.date_single)
        elif (self.date_single.value or "").strip() and len(self.date_single.value.strip()) == 10:
            # Keep active single-day filter if range fields are both empty
            return

        self.current_filters["from"] = from_iso
        self.current_filters["to"] = to_iso
        self.measurement_offset = 0
        self.load_data()

    def set_preset_today(self):
        today_br = date.today().strftime("%d/%m/%Y")
        self._set_masked_value(self.date_single, today_br)
        self._safe_update(self.date_single)
        self.on_single_date_change(today_br)

    def set_preset(self, days):
        today = date.today()
        self._set_masked_value(self.date_single, "")
        self._set_masked_value(self.date_from, (today - timedelta(days=days)).strftime("%d/%m/%Y"))
        self._set_masked_value(self.date_to, today.strftime("%d/%m/%Y"))
        self.on_date_change()

    def set_preset_month(self):
        today = date.today()
        self._set_masked_value(self.date_single, "")
        self._set_masked_value(self.date_from, date(today.year, today.month, 1).strftime("%d/%m/%Y"))
        self._set_masked_value(self.date_to, today.strftime("%d/%m/%Y"))
        self.on_date_change()

    def clear_date_filters(self):
        self._set_masked_value(self.date_single, "")
        self._set_masked_value(self.date_from, "")
        self._set_masked_value(self.date_to, "")
        for ctrl in (self.date_single, self.date_from, self.date_to):
            self._safe_update(ctrl)
        self.current_filters["from"] = None
        self.current_filters["to"] = None
        self.measurement_offset = 0
        self.load_data()

    def toggle_form(self):
        self.show_form = not self.show_form
        if self.show_form:
            self._set_masked_value(self.form_date, date.today().strftime("%d/%m/%Y"))
            self._set_masked_value(self.form_time, datetime.now().strftime("%H:%M"))
            self.form_glucose.error = None
        self.form_container.visible = self.show_form
        self.form_container.offset = ft.Offset(0, 0) if self.show_form else ft.Offset(0, -0.1)
        self.form_container.opacity = 1 if self.show_form else 0
        self._safe_update(self.form_container)

    def save_measurement(self, e):
        try:
            date_iso = parse_date_br_to_iso(self.form_date.value)
        except ValueError as ex:
            self.form_date.error = str(ex)
            self._safe_update(self.form_date)
            self._toast(str(ex), ft.Colors.RED)
            return

        try:
            time_val = validate_time_hhmm(self.form_time.value)
        except ValueError as ex:
            self.form_time.error = str(ex)
            self._safe_update(self.form_time)
            self._toast(str(ex), ft.Colors.RED)
            return

        try:
            data = {
                "date": date_iso,
                "time": time_val,
                "type": self.form_type.value,
                "glucose": self.form_glucose.value,
                "notes": self.form_notes.value or "",
            }
            create_measurement(data)
            self._set_masked_value(self.form_date, date.today().strftime("%d/%m/%Y"))
            self._set_masked_value(self.form_time, datetime.now().strftime("%H:%M"))
            self.form_glucose.value = ""
            self.form_notes.value = ""
            self.toggle_form()
            self.load_data()
            self._toast("Medição salva!", ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro: {ex}", ft.Colors.RED)

    def edit_measurement(self, measurement):
        date_field = self._make_masked_field(
            label="Data",
            hint_text="dd/mm/aaaa",
            initial_value=format_date_br(measurement["date"]),
            mask_fn=apply_date_mask,
            validator_fn=parse_date_br_to_iso,
            width=165,
            required=True,
        )
        time_field = self._make_masked_field(
            label="Hora",
            hint_text="HH:mm",
            initial_value=measurement["time"][:5],
            mask_fn=apply_time_mask,
            validator_fn=validate_time_hhmm,
            width=130,
            required=True,
        )
        type_field = ft.Dropdown(
            label="Tipo",
            value=measurement["type"],
            width=220,
            options=[ft.DropdownOption(key=t["name"], text=t["name"]) for t in self.types],
        )
        glucose_field = ft.TextField(
            label="Glicemia (mg/dL)",
            value=str(measurement["glucose"]),
            width=150,
            input_filter=ft.NumbersOnlyInputFilter(),
        )
        notes_field = ft.TextField(
            label="Observações",
            value=measurement.get("notes", ""),
            multiline=True,
            min_lines=2,
            max_lines=4,
            width=420,
        )

        def close_dialog(_e):
            self.page.pop_dialog()

        def save_edit(_e):
            try:
                date_iso = parse_date_br_to_iso(date_field.value)
            except ValueError as ex:
                date_field.error = str(ex)
                self._safe_update(date_field)
                self._toast(str(ex), ft.Colors.RED)
                return

            try:
                time_val = validate_time_hhmm(time_field.value)
            except ValueError as ex:
                time_field.error = str(ex)
                self._safe_update(time_field)
                self._toast(str(ex), ft.Colors.RED)
                return

            try:
                update_measurement(measurement["id"], {
                    "date": date_iso,
                    "time": time_val,
                    "type": type_field.value,
                    "glucose": glucose_field.value,
                    "notes": notes_field.value or "",
                })
                self.page.pop_dialog()
                self.load_data()
                self._toast("Medição atualizada!", ft.Colors.GREEN)
            except Exception as ex:
                self._toast(f"Erro: {ex}", ft.Colors.RED)

        dlg = ft.AlertDialog(
            title=ft.Text("Editar medição"),
            content=ft.Column([
                ft.Row([date_field, time_field], spacing=10),
                type_field,
                glucose_field,
                notes_field,
            ], tight=True, spacing=10),
            actions=[
                ft.TextButton("Cancelar", on_click=close_dialog),
                ft.FilledButton("Salvar", on_click=save_edit),
            ],
        )
        self.page.show_dialog(dlg)
    
    def delete_m(self, id):
        if delete_measurement(id):
            self.load_data()
            self._toast("Excluído", ft.Colors.ORANGE)

    # ===== BACKUP EVENTS =====
    def create_backup(self, e=None):
        try:
            backup_path = create_backup()
            self.update_backup_menu()
            self._toast(f"Backup criado: {os.path.basename(backup_path)}", ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro ao criar backup: {ex}", ft.Colors.RED)

    def update_backup_menu(self):
        backups = list_backups()
        items = [
            ft.PopupMenuItem(content="Criar Backup Agora", icon=ft.Icons.BACKUP, on_click=lambda e: self.create_backup()),
            ft.PopupMenuItem(content="Restaurar Backup...", icon=ft.Icons.RESTORE, on_click=lambda e: self.show_restore_dialog()),
            ft.PopupMenuItem(content="Exportar Backup...", icon=ft.Icons.DOWNLOAD, on_click=lambda e: self.export_backup()),
            ft.PopupMenuItem(content="Importar Backup...", icon=ft.Icons.UPLOAD, on_click=lambda e: self.import_backup()),
            ft.PopupMenuItem(content="Importar do Excel (.xlsm)...", icon=ft.Icons.TABLE_VIEW, on_click=lambda e: self.import_excel()),
            ft.PopupMenuItem(content="Emitir Relatório PDF...", icon=ft.Icons.PICTURE_AS_PDF, on_click=lambda e: self.show_report_dialog()),
            ft.PopupMenuItem(content="Abrir Pasta de Backups", icon=ft.Icons.FOLDER_OPEN, on_click=lambda e: self.open_backup_folder()),
            ft.PopupMenuItem(content="Configurar Pasta de Backup...", icon=ft.Icons.SETTINGS, on_click=lambda e: self.show_backup_folder_dialog()),
            ft.PopupMenuItem(),
        ]
        if backups:
            items.append(ft.PopupMenuItem(content="Backups Recentes:", icon=ft.Icons.HISTORY, disabled=True))
            for b in backups[:5]:
                items.append(ft.PopupMenuItem(
                    content=f"{b['name']} ({b['size'] // 1024} KB) - {b['mtime'].strftime('%d/%m/%Y %H:%M')}",
                    on_click=lambda e, p=b['path']: self.confirm_restore(p)
                ))
        items.append(ft.PopupMenuItem())
        items.append(ft.PopupMenuItem(content=f"Banco: {get_db_size() // 1024} KB | Medições: {get_measurements_count()}", icon=ft.Icons.INFO, disabled=True))
        self.backup_menu.items = items
        self.backup_menu.update()

    def show_restore_dialog(self, e=None):
        backups = list_backups()
        if not backups:
            self._toast("Nenhum backup disponível", ft.Colors.ORANGE)
            return

        def on_restore(e, backup_path):
            self.page.pop_dialog()
            self.confirm_restore(backup_path)

        def close_dlg(e):
            self.page.pop_dialog()

        content = ft.Column([
            ft.Text("Selecione o backup para restaurar:", size=14),
            ft.ListView(
                controls=[
                    ft.ListTile(
                        title=ft.Text(b["name"]),
                        subtitle=ft.Text(f"{b['size'] // 1024} KB - {b['mtime'].strftime('%d/%m/%Y %H:%M')}"),
                        on_click=lambda e, p=b["path"]: on_restore(e, p),
                        trailing=ft.Icon(ft.Icons.RESTORE),
                    ) for b in backups
                ],
                height=300,
                spacing=5,
            ),
        ], tight=True, spacing=10)

        dlg = ft.AlertDialog(
            title=ft.Text("Restaurar Backup"),
            content=content,
            actions=[ft.TextButton("Cancelar", on_click=close_dlg)],
            actions_alignment=ft.MainAxisAlignment.END,
        )
        self.page.show_dialog(dlg)

    def confirm_restore(self, backup_path):
        def do_restore(e):
            self.page.pop_dialog()
            try:
                restore_backup(backup_path)
                self.load_data()
                self.update_backup_menu()
                self._toast("Backup restaurado com sucesso!", ft.Colors.GREEN)
            except Exception as ex:
                self._toast(f"Erro ao restaurar: {ex}", ft.Colors.RED)

        def cancel(e):
            self.page.pop_dialog()

        dlg = ft.AlertDialog(
            title=ft.Text("Confirmar Restauração"),
            content=ft.Text("Isso substituirá todos os dados atuais. Tem certeza?"),
            actions=[ft.TextButton("Cancelar", on_click=cancel), ft.FilledButton("Restaurar", on_click=do_restore, bgcolor=ft.Colors.RED)],
            actions_alignment=ft.MainAxisAlignment.END,
        )
        self.page.show_dialog(dlg)

    def export_backup(self, e=None):
        backups = list_backups()
        if not backups:
            self._toast("Nenhum backup para exportar", ft.Colors.ORANGE)
            return

        def on_export(e, backup_path):
            self.page.pop_dialog()
            self._pending_export_path = backup_path
            self.save_picker.save_file(
                file_name=os.path.basename(backup_path),
                allowed_extensions=["db"],
                dialog_title="Exportar Backup",
            )

        def close_dlg(e):
            self.page.pop_dialog()

        content = ft.Column([
            ft.Text("Selecione o backup para exportar:", size=14),
            ft.ListView(
                controls=[
                    ft.ListTile(
                        title=ft.Text(b["name"]),
                        subtitle=ft.Text(f"{b['size'] // 1024} KB - {b['mtime'].strftime('%d/%m/%Y %H:%M')}"),
                        on_click=lambda e, p=b["path"]: on_export(e, p),
                        trailing=ft.Icon(ft.Icons.DOWNLOAD),
                    ) for b in backups
                ],
                height=300,
                spacing=5,
            ),
        ], tight=True, spacing=10)

        dlg = ft.AlertDialog(
            title=ft.Text("Exportar Backup"),
            content=content,
            actions=[ft.TextButton("Cancelar", on_click=close_dlg)],
            actions_alignment=ft.MainAxisAlignment.END,
        )
        self.page.show_dialog(dlg)

    def do_export(self, src_path, dest_path):
        try:
            export_backup(src_path, dest_path)
            self._toast(f"Backup exportado para: {dest_path}", ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro ao exportar: {ex}", ft.Colors.RED)

    def import_backup(self, e=None):
        self.open_picker.pick_files(
            allowed_extensions=["db"],
            dialog_title="Importar Backup",
            allow_multiple=False,
        )

    def _on_save_result(self, e):
        if self._pending_report_period and e.path:
            period = self._pending_report_period
            self._pending_report_period = None
            self.generate_report(e.path, period)
            return
        src_path, self._pending_export_path = self._pending_export_path, None
        if e.path and src_path:
            self.do_export(src_path, e.path)

    def _on_open_result(self, e):
        if e.files:
            self.do_import(e.files[0].path)

    def import_excel(self, e=None):
        self.excel_picker.pick_files(
            allowed_extensions=["xlsm", "xlsx", "xls"],
            dialog_title="Importar do Excel",
            allow_multiple=False,
        )

    def _on_excel_result(self, e):
        if e.files:
            self.do_excel_import(e.files[0].path)

    def do_excel_import(self, src_path):
        try:
            result = import_from_excel(src_path)
            self.load_data()
            self.update_backup_menu()
            msg = f'Importados {result["imported"]} registros'
            if result["skipped"]:
                msg += f', {result["skipped"]} ignorados'
            if result["unknown_types"]:
                msg += f' (tipos desconhecidos: {", ".join(result["unknown_types"])})'
            self._toast(msg, ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro ao importar Excel: {ex}", ft.Colors.RED)

    def do_import(self, src_path):
        try:
            import_backup(src_path)
            self.load_data()
            self.update_backup_menu()
            self._toast("Backup importado com sucesso!", ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro ao importar: {ex}", ft.Colors.RED)

    def _choose_report_period(self, period):
        self._pending_report_period = period
        today = date.today()
        if period == "week":
            name = f"Sugar-Control-semana-{today.isoformat()}.pdf"
        else:
            name = f"Sugar-Control-mes-{today.strftime('%Y-%m')}.pdf"
        self.save_picker.save_file(
            file_name=name,
            allowed_extensions=["pdf"],
            dialog_title="Salvar relatório PDF",
        )

    def show_report_dialog(self, e=None):
        def choose(period):
            self.page.pop_dialog()
            self._choose_report_period(period)

        dlg = ft.AlertDialog(
            title=ft.Text("Emitir relatório PDF"),
            content=ft.Text("Selecione o período do relatório."),
            actions=[
                ft.TextButton("Semana", on_click=lambda _e: choose("week")),
                ft.TextButton("Mês", on_click=lambda _e: choose("month")),
                ft.TextButton("Cancelar", on_click=lambda _e: self.page.pop_dialog()),
            ],
        )
        self.page.show_dialog(dlg)

    def generate_report(self, dest_path, period):
        today = date.today()
        if period == "week":
            start = today - timedelta(days=today.weekday())
            title = f"Relatorio semanal - {start.isoformat()} a {today.isoformat()}"
        else:
            start = date(today.year, today.month, 1)
            title = f"Relatorio mensal - {today.strftime('%m/%Y')}"
        filters = {"from": start.isoformat(), "to": today.isoformat(), "limit": 1000}
        rows, _ = get_measurements({**filters, "sort": "asc", "sort_by": "date"})
        summary = get_summary({"from": start.isoformat(), "to": today.isoformat()})
        try:
            generate_simple_pdf(dest_path, title, summary, rows)
            self._toast(f"Relatório PDF criado: {dest_path}", ft.Colors.GREEN)
        except Exception as ex:
            self._toast(f"Erro ao gerar PDF: {ex}", ft.Colors.RED)

    def open_backup_folder(self, e=None):
        try:
            if hasattr(os, "startfile"):
                os.startfile(BACKUP_DIR)  # type: ignore[attr-defined]
            else:
                import subprocess
                subprocess.run(["explorer", BACKUP_DIR], check=False)
        except Exception:
            pass

    def show_backup_folder_dialog(self, e=None):
        field = ft.TextField(
            label="Pasta de backup",
            value=get_backup_dir(),
            expand=True,
        )

        def close_dialog(_e):
            self.page.pop_dialog()

        def save_folder(_e):
            try:
                set_backup_dir(field.value)
                self.update_backup_menu()
                self.page.pop_dialog()
                self._toast("Pasta de backup atualizada", ft.Colors.GREEN)
            except Exception as ex:
                self._toast(str(ex), ft.Colors.RED)

        dlg = ft.AlertDialog(
            title=ft.Text("Configurar backup automático"),
            content=field,
            actions=[
                ft.TextButton("Cancelar", on_click=close_dialog),
                ft.FilledButton("Salvar", on_click=save_folder),
            ],
        )
        self.page.show_dialog(dlg)


def main(page: ft.Page):
    init_db()
    app = SugarControlApp(page)
    def on_close(_e):
        try:
            create_backup()
        except Exception as ex:
            print(f"Falha no backup automático: {ex}")
    page.on_close = on_close


def _run_cli_import():
    if len(sys.argv) < 3 or sys.argv[1] != "--import-excel":
        return False
    init_db()
    try:
        result = import_from_excel(sys.argv[2])
        result["ok"] = True
    except Exception as ex:
        result = {"ok": False, "error": str(ex)}
    out = sys.argv[3] if len(sys.argv) >= 4 else os.path.join(DB_DIR, "last_import.json")
    try:
        _ensure_dir(os.path.dirname(out))
        with open(out, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False)
    except OSError:
        pass
    return True


if __name__ == "__main__":
    if not _run_cli_import():
        ft.run(main)