import json
import sys
from datetime import date, datetime, time

import openpyxl
from openpyxl.utils.datetime import from_excel


def date_text(value, epoch):
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (int, float)):
        converted = from_excel(value, epoch)
        return converted.date().isoformat() if isinstance(converted, datetime) else converted.isoformat()
    if isinstance(value, str):
        for date_format in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
            try:
                return datetime.strptime(value.strip(), date_format).date().isoformat()
            except ValueError:
                continue
    raise ValueError(f"Data inválida na planilha: {value!r}")


def time_text(value, epoch):
    if isinstance(value, datetime):
        return value.strftime("%H:%M:%S")
    if isinstance(value, time):
        return value.strftime("%H:%M:%S")
    if isinstance(value, (int, float)):
        converted = from_excel(value, epoch)
        return converted.strftime("%H:%M:%S")
    if isinstance(value, str):
        for time_format in ("%H:%M", "%H:%M:%S", "%H.%M"):
            try:
                return datetime.strptime(value.strip(), time_format).strftime("%H:%M:%S")
            except ValueError:
                continue
    raise ValueError(f"Hora inválida na planilha: {value!r}")


def read_measurements(path):
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if "Medicoes" not in workbook.sheetnames:
            raise ValueError('A planilha "Medicoes" não foi encontrada.')
        worksheet = workbook["Medicoes"]
        rows = []
        for row in worksheet.iter_rows(min_row=2, values_only=True):
            if (
                len(row) < 5
                or row[1] in (None, "")
                or row[2] in (None, "")
                or row[4] in (None, "")
            ):
                continue
            rows.append({
                "date": date_text(row[1], workbook.epoch),
                "time": time_text(row[2], workbook.epoch),
                "type": str(row[3]).strip() if row[3] is not None else "",
                "glucose": row[4],
                "notes": str(row[5] or "") if len(row) > 5 else "",
            })
        return rows
    finally:
        workbook.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Uso: read_excel_for_import.py <arquivo.xlsm>")
    print(json.dumps({"rows": read_measurements(sys.argv[1])}, ensure_ascii=False))
