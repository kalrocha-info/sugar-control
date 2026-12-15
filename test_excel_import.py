import os
import sys
import tempfile
import unittest
from datetime import datetime, time

import openpyxl

sys.path.insert(
    0,
    os.path.join(os.path.dirname(__file__), "server", "src", "scripts"),
)
from read_excel_for_import import read_measurements


class ExcelImportParserTests(unittest.TestCase):
    def test_reads_macro_enabled_workbook_as_measurement_rows(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = os.path.join(temp_dir, "measurements.xlsm")
            workbook = openpyxl.Workbook()
            worksheet = workbook.active
            worksheet.title = "Medicoes"
            worksheet.append(["ID", "Data", "Hora", "Tipo", "Glicemia", "Notas"])
            worksheet.append([
                1,
                datetime(2026, 12, 14),
                time(8, 30),
                "Jejum",
                95,
                "Importação teste",
            ])
            workbook.save(path)

            rows = read_measurements(path)

        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0], {
            "date": "2026-12-14",
            "time": "08:30:00",
            "type": "Jejum",
            "glucose": 95,
            "notes": "Importação teste",
        })

    def test_requires_measurements_sheet(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = os.path.join(temp_dir, "measurements.xlsx")
            openpyxl.Workbook().save(path)

            with self.assertRaisesRegex(ValueError, 'planilha "Medicoes"'):
                read_measurements(path)


if __name__ == "__main__":
    unittest.main()
