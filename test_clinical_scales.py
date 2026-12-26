import json
import os
import sqlite3
import tempfile
import unittest

import clinical
import sugar_control_flet as app


class ClinicalClassificationTests(unittest.TestCase):
    def label(self, glucose, bounds):
        return clinical.classify(glucose, bounds)["label"]

    def test_standard_scale_boundaries(self):
        bounds = clinical.STANDARD_BOUNDS
        cases = [
            (20, "Hipoglicemia extrema"),
            (39, "Hipoglicemia extrema"),
            (40, "Hipoglicemia grave"),
            (49, "Hipoglicemia grave"),
            (50, "Hipoglicemia moderada"),
            (59, "Hipoglicemia moderada"),
            (60, "Alerta de hipoglicemia"),
            (69, "Alerta de hipoglicemia"),
            (70, "Normoglicemia / No alvo"),
            (110, "Normoglicemia / No alvo"),
            (111, "Hiperglicemia leve"),
            (140, "Hiperglicemia leve"),
            (141, "Hiperglicemia moderada"),
            (200, "Hiperglicemia moderada"),
            (201, "Hiperglicemia grave"),
            (300, "Hiperglicemia grave"),
            (301, "Hiperglicemia extrema"),
            (600, "Hiperglicemia extrema"),
        ]
        for glucose, expected in cases:
            with self.subTest(glucose=glucose):
                self.assertEqual(self.label(glucose, bounds), expected)

    def test_base_custom_scale_boundaries(self):
        bounds = clinical.BASE_CUSTOM_BOUNDS
        cases = [
            (39, "Hipoglicemia extrema"),
            (40, "Hipoglicemia grave"),
            (50, "Hipoglicemia moderada"),
            (69, "Hipoglicemia moderada"),
            (70, "Alerta de hipoglicemia"),
            (79, "Alerta de hipoglicemia"),
            (80, "Normoglicemia / No alvo"),
            (130, "Normoglicemia / No alvo"),
            (131, "Hiperglicemia leve"),
            (200, "Hiperglicemia leve"),
            (201, "Hiperglicemia moderada"),
            (300, "Hiperglicemia moderada"),
            (301, "Hiperglicemia grave"),
            (350, "Hiperglicemia grave"),
            (351, "Hiperglicemia extrema"),
        ]
        for glucose, expected in cases:
            with self.subTest(glucose=glucose):
                self.assertEqual(self.label(glucose, bounds), expected)

    def test_severities_and_ranges(self):
        bands = clinical.describe_bands(clinical.BASE_CUSTOM_BOUNDS)
        self.assertEqual(
            [band["severity"] for band in bands],
            ["Extremo", "Grave", "Crítico", "Alerta", "Ideal",
             "Alerta", "Crítico", "Grave", "Extremo"],
        )
        self.assertEqual(
            [band["range"] for band in bands],
            ["< 40", "40–<50", "50–<70", "70–<80", "80–130",
             ">130–200", ">200–300", ">300–350", "> 350"],
        )

    def test_invalid_bounds_are_rejected(self):
        invalid = [
            None,
            [40, 50, 60],                                  # too few
            [40, 50, 60, 70, 110, 140, 200, 300, 400],      # too many
            [40, 50, 50, 70, 110, 140, 200, 300],           # repeated / overlap
            [40, 60, 50, 70, 110, 140, 200, 300],           # decreasing
            [10, 50, 60, 70, 110, 140, 200, 300],           # below valid range
            [40, 50, 60, 70, 110, 140, 200, 601],           # above valid range
            [40, 50, 60, 70, 110, 140, 200, "300"],         # not a number
            [40, 50, 60, 70, 110, 140, 200, 300.5],         # not an integer
            [40, 50, 60, 70, 110, 140, 200, True],          # bool is not a bound
        ]
        for bounds in invalid:
            with self.subTest(bounds=bounds):
                with self.assertRaises(ValueError):
                    clinical.validate_bounds(bounds)


class ClinicalScalePersistenceTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        app.DB_PATH = os.path.join(self.temp_dir.name, "glucemia.db")
        app.DB_DIR = self.temp_dir.name
        app.BACKUP_DIR = os.path.join(self.temp_dir.name, "backups")
        os.makedirs(app.BACKUP_DIR, exist_ok=True)
        app.init_db()

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_seed_standard_fixed_and_base_custom_active(self):
        scales = app.list_scales()
        self.assertEqual(len(scales), 2)
        standard = next(s for s in scales if s["kind"] == "standard")
        custom = next(s for s in scales if s["kind"] == "custom")
        self.assertEqual(standard["bounds"], list(clinical.STANDARD_BOUNDS))
        self.assertEqual(custom["bounds"], list(clinical.BASE_CUSTOM_BOUNDS))
        self.assertFalse(standard["is_active"])
        self.assertTrue(custom["is_active"])
        self.assertEqual(app.get_active_scale()["id"], custom["id"])

    def test_init_db_is_idempotent_and_keeps_active_choice(self):
        standard = next(s for s in app.list_scales() if s["kind"] == "standard")
        app.activate_scale(standard["id"])
        app.init_db()
        app.init_db()
        self.assertEqual(len(app.list_scales()), 2)
        self.assertEqual(app.get_active_scale()["id"], standard["id"])

    def test_crud_duplicate_reset_and_safeguards(self):
        created = app.create_scale("Pré-consulta", [40, 50, 60, 75, 120, 180, 250, 320])
        self.assertEqual(created["bounds"], [40, 50, 60, 75, 120, 180, 250, 320])

        with self.assertRaises(ValueError):
            app.create_scale("pré-consulta")  # unique name, case-insensitive
        with self.assertRaises(ValueError):
            app.create_scale("   ")
        with self.assertRaises(ValueError):
            app.create_scale("Outra", [40, 40, 60, 70, 110, 140, 200, 300])

        updated = app.update_scale(
            created["id"], name="Pré-consulta 2",
            bounds=[40, 50, 60, 80, 130, 200, 300, 350],
        )
        self.assertEqual(updated["name"], "Pré-consulta 2")

        duplicate = app.duplicate_scale(created["id"])
        self.assertEqual(duplicate["name"], "Cópia de Pré-consulta 2")
        self.assertEqual(duplicate["bounds"], updated["bounds"])
        duplicate2 = app.duplicate_scale(created["id"])
        self.assertEqual(duplicate2["name"], "Cópia de Pré-consulta 2 (2)")

        app.update_scale(duplicate["id"], bounds=[40, 50, 60, 70, 110, 140, 200, 300])
        reset = app.reset_scale(duplicate["id"])
        self.assertEqual(reset["bounds"], list(clinical.BASE_CUSTOM_BOUNDS))

        # Active scale cannot be deleted; after activating another it can.
        active = app.get_active_scale()
        with self.assertRaises(ValueError):
            app.delete_scale(active["id"])
        app.activate_scale(created["id"])
        self.assertTrue(app.delete_scale(active["id"]))
        self.assertEqual(app.get_active_scale()["id"], created["id"])

    def test_standard_scale_is_fixed(self):
        standard = next(s for s in app.list_scales() if s["kind"] == "standard")
        with self.assertRaises(ValueError):
            app.update_scale(standard["id"], bounds=list(clinical.BASE_CUSTOM_BOUNDS))
        with self.assertRaises(ValueError):
            app.update_scale(standard["id"], name="Outro nome")
        with self.assertRaises(ValueError):
            app.delete_scale(standard["id"])
        with self.assertRaises(ValueError):
            app.reset_scale(standard["id"])
        with self.assertRaises(ValueError):
            app.create_scale(clinical.STANDARD_SCALE_NAME)
        # But it can be duplicated into an editable custom scale and activated.
        copy = app.duplicate_scale(standard["id"], "Base padrão editável")
        self.assertEqual(copy["kind"], "custom")
        self.assertEqual(copy["bounds"], list(clinical.STANDARD_BOUNDS))
        app.activate_scale(standard["id"])
        self.assertEqual(app.get_active_scale()["kind"], "standard")

    def test_migration_over_old_database_keeps_measurements(self):
        old_dir = tempfile.TemporaryDirectory()
        self.addCleanup(old_dir.cleanup)
        app.DB_PATH = os.path.join(old_dir.name, "glucemia.db")
        app.DB_DIR = old_dir.name

        # Simulate a pre-scales database with real measurements.
        conn = sqlite3.connect(app.DB_PATH)
        conn.executescript("""
            CREATE TABLE measurement_types (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                display_order INTEGER NOT NULL DEFAULT 0,
                description TEXT
            );
            CREATE TABLE measurements (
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
            INSERT INTO measurement_types (id, name, display_order) VALUES (1, 'Jejum', 1);
            INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated)
            VALUES ('2026-12-16', '07:30', 1, 95, 'medição real simulada', 4.9);
            INSERT INTO measurements (date, time, type_id, glucose, notes, hba1c_estimated)
            VALUES ('2026-12-16', '12:00', 1, 210, NULL, 8.9);
        """)
        conn.commit()
        conn.close()

        app.init_db()
        app.init_db()  # idempotent

        rows, total = app.get_measurements({})
        self.assertEqual(total, 2)
        self.assertEqual(sorted(row["glucose"] for row in rows), [95, 210])
        self.assertEqual(app.get_active_scale()["bounds"], list(clinical.BASE_CUSTOM_BOUNDS))
        self.assertEqual(len(app.list_scales()), 2)

    def test_pdf_comment_uses_active_scale(self):
        rows = [{
            "date": "2026-12-16", "time": "08:00", "type": "Jejum",
            "glucose": 115, "notes": "",
        }]
        summary = {"total": 1, "avg_glucose": 115.0, "hba1c_estimated": 5.6,
                   "pct_in_target": 100}

        # Base custom scale: 115 is Ideal, so no alert comment.
        dest = os.path.join(self.temp_dir.name, "custom.pdf")
        app.generate_simple_pdf(dest, "Relatório", summary, rows)
        raw = open(dest, "rb").read()
        self.assertNotIn("Hiperglicemia leve".encode("cp1252"), raw)
        self.assertIn(clinical.BASE_CUSTOM_SCALE_NAME.encode("cp1252"), raw)

        # Standard scale: 115 is Hiperglicemia leve (Alerta).
        standard = next(s for s in app.list_scales() if s["kind"] == "standard")
        app.activate_scale(standard["id"])
        dest2 = os.path.join(self.temp_dir.name, "standard.pdf")
        app.generate_simple_pdf(dest2, "Relatório", summary, rows)
        raw2 = open(dest2, "rb").read()
        # Parentheses are escaped in the PDF content stream.
        self.assertIn("Hiperglicemia leve \\(Alerta\\)".encode("cp1252"), raw2)

    def test_summary_and_distribution_follow_active_scale(self):
        values = [35, 45, 55, 65, 75, 80, 110, 115, 130, 150, 220, 320, 360]
        for hour, glucose in enumerate(values):
            app.create_measurement({
                "date": "2026-12-16", "time": f"{hour:02d}:00",
                "type": "Jejum", "glucose": glucose,
            })

        # Personalizada base ativa (Ideal 80–130, inclusivo nos extremos).
        custom = app.get_summary({})
        self.assertEqual(custom["active_scale"]["kind"], "custom")
        self.assertEqual(custom["in_target_count"], 4)   # 80, 110, 115, 130
        self.assertEqual(custom["pct_in_target"], 31)
        self.assertEqual(
            [band["count"] for band in custom["distribution"]],
            [1, 1, 2, 1, 4, 1, 1, 1, 1],
        )
        self.assertEqual(custom["alerts"]["hypoglycemia"],
                         {"Alerta": 1, "Crítico": 2, "Grave": 1, "Extremo": 1, "total": 5})
        self.assertEqual(custom["alerts"]["hyperglycemia"],
                         {"Alerta": 1, "Crítico": 1, "Grave": 1, "Extremo": 1, "total": 4})

        # Padrão ativa (Ideal 70–110): mesmos dados, outros resultados.
        standard = next(s for s in app.list_scales() if s["kind"] == "standard")
        app.activate_scale(standard["id"])
        standard_summary = app.get_summary({})
        self.assertEqual(standard_summary["active_scale"]["kind"], "standard")
        self.assertEqual(standard_summary["in_target_count"], 3)  # 75, 80, 110
        self.assertEqual(standard_summary["pct_in_target"], 23)
        self.assertEqual(
            [band["count"] for band in standard_summary["distribution"]],
            [1, 1, 1, 1, 3, 2, 1, 1, 2],
        )
        self.assertEqual(standard_summary["alerts"]["hypoglycemia"],
                         {"Alerta": 1, "Crítico": 1, "Grave": 1, "Extremo": 1, "total": 4})
        self.assertEqual(standard_summary["alerts"]["hyperglycemia"],
                         {"Alerta": 2, "Crítico": 1, "Grave": 1, "Extremo": 2, "total": 6})

        # Rótulos médicos e severidades iguais nas duas; só os valores mudam.
        self.assertEqual(
            [band["label"] for band in custom["distribution"]],
            [band["label"] for band in standard_summary["distribution"]],
        )
        self.assertEqual(
            [band["severity"] for band in custom["distribution"]],
            [band["severity"] for band in standard_summary["distribution"]],
        )
        self.assertNotEqual(
            [band["range"] for band in custom["distribution"]],
            [band["range"] for band in standard_summary["distribution"]],
        )
        # Alertas já não dependem do perfil diabético/HbA1c.
        self.assertGreater(
            standard_summary["alerts"]["hypoglycemia"]["total"]
            + standard_summary["alerts"]["hyperglycemia"]["total"], 0)

    def test_settings_view_and_scale_editor_build(self):
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.active_scale = app.get_active_scale()
        settings = view.build_settings()
        self.assertEqual(len(settings.controls), 3)  # Escalas, Backups, PDF

        editor = view._build_scale_editor_dialog()
        self.assertIsNotNone(editor.content)
        custom = next(s for s in app.list_scales() if s["kind"] == "custom")
        editor_existing = view._build_scale_editor_dialog(custom)
        self.assertIsNotNone(editor_existing.content)


class ParityCasesTests(unittest.TestCase):
    """Mesmos casos de tests/parity-cases.json executados no Node (Electron)."""

    @classmethod
    def setUpClass(cls):
        path = os.path.join(os.path.dirname(__file__), "tests", "parity-cases.json")
        with open(path, encoding="utf-8") as handle:
            cls.cases = json.load(handle)

    def test_parity_bands_and_classification(self):
        for scale_key in ("standard", "base_custom"):
            scale = self.cases["scales"][scale_key]
            self.assertEqual(clinical.describe_bands(scale["bounds"]), scale["bands"])
            for case in scale["classification"]:
                with self.subTest(scale=scale_key, glucose=case["glucose"]):
                    band = clinical.classify(case["glucose"], scale["bounds"])
                    self.assertEqual(band["index"], case["index"])
                    self.assertEqual(band["label"], case["label"])
                    self.assertEqual(band["severity"], case["severity"])

    def test_parity_summary_both_scales(self):
        dataset = self.cases["summary_dataset"]
        with tempfile.TemporaryDirectory() as temp_dir:
            app.DB_PATH = os.path.join(temp_dir, "glucemia.db")
            app.DB_DIR = temp_dir
            app.BACKUP_DIR = os.path.join(temp_dir, "backups")
            os.makedirs(app.BACKUP_DIR, exist_ok=True)
            app.init_db()
            for hour, glucose in enumerate(dataset["glucose_values"]):
                app.create_measurement({
                    "date": dataset["date"], "time": f"{hour:02d}:00",
                    "type": dataset["type"], "glucose": glucose,
                })
            summaries = {"base_custom": app.get_summary({})}
            standard = next(s for s in app.list_scales() if s["kind"] == "standard")
            app.activate_scale(standard["id"])
            summaries["standard"] = app.get_summary({})
            for scale_key, summary in summaries.items():
                expected = dataset["expected"][scale_key]
                with self.subTest(scale=scale_key):
                    self.assertEqual(summary["in_target_count"], expected["in_target_count"])
                    self.assertEqual(summary["pct_in_target"], expected["pct_in_target"])
                    self.assertEqual(
                        [band["count"] for band in summary["distribution"]],
                        expected["distribution_counts"],
                    )
                    self.assertEqual(summary["alerts"], expected["alerts"])


if __name__ == "__main__":
    unittest.main()
