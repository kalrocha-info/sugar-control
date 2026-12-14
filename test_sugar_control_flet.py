import os
import tempfile
import unittest

import sugar_control_flet as app


class SugarControlFletTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        app.DB_PATH = os.path.join(self.temp_dir.name, "glucemia.db")
        app.DB_DIR = self.temp_dir.name
        app.BACKUP_DIR = os.path.join(self.temp_dir.name, "backups")
        os.makedirs(app.BACKUP_DIR, exist_ok=True)
        app.init_db()

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_estimated_hba1c(self):
        self.assertEqual(app.estimate_hba1c(126), 6.0)

    def test_schema_has_default_types(self):
        types = app.get_types()
        self.assertGreaterEqual(len(types), 10)
        self.assertIn("Jejum", [item["name"] for item in types])

    def test_create_read_summary_and_delete(self):
        created = app.create_measurement({
            "date": "2026-12-14",
            "time": "08:30",
            "type": "Jejum",
            "glucose": "95",
            "notes": "Teste automatizado",
        })
        self.assertEqual(created["glucose"], 95)

        rows, total = app.get_measurements({})
        self.assertEqual(total, 1)
        self.assertEqual(len(rows), 1)

        summary = app.get_summary({})
        self.assertEqual(summary["total"], 1)
        self.assertEqual(summary["avg_glucose"], 95)

        self.assertTrue(app.delete_measurement(created["id"]))

    def test_rejects_glucose_outside_range(self):
        with self.assertRaises(ValueError):
            app.create_measurement({
                "date": "2026-12-14",
                "time": "08:30",
                "type": "Jejum",
                "glucose": "1001",
            })

    def test_rejects_unknown_type(self):
        with self.assertRaises(ValueError):
            app.create_measurement({
                "date": "2026-12-14",
                "time": "08:30",
                "type": "Tipo inexistente",
                "glucose": "95",
            })

    def test_create_and_export_database_backup(self):
        app.create_measurement({
            "date": "2026-12-14",
            "time": "08:30",
            "type": "Jejum",
            "glucose": "95",
        })
        backup = app.create_backup()
        self.assertTrue(os.path.isfile(backup))

        exported = os.path.join(self.temp_dir.name, "exported.db")
        app.export_backup(backup, exported)
        self.assertTrue(os.path.isfile(exported))


if __name__ == "__main__":
    unittest.main()
