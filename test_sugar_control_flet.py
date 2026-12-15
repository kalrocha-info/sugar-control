import os
import tempfile
import unittest
from unittest.mock import patch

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
        self.assertEqual([item["display_order"] for item in types[:10]], list(range(1, 11)))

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

    def test_recent_measurements_and_pagination(self):
        for hour in range(6):
            app.create_measurement({
                "date": "2026-12-14",
                "time": f"{8 + hour:02d}:00",
                "type": "Jejum",
                "glucose": str(90 + hour),
            })

        recent, total = app.get_measurements({
            "limit": app.RECENT_MEASUREMENTS_LIMIT,
            "sort": "desc",
        })
        page, page_total = app.get_measurements({
            "limit": 2,
            "offset": 2,
            "sort": "desc",
        })

        self.assertEqual(total, 6)
        self.assertEqual(len(recent), 5)
        self.assertEqual(recent[0]["time"], "13:00")
        self.assertEqual(page_total, 6)
        self.assertEqual([item["time"] for item in page], ["11:00", "10:00"])

    def test_trends_support_daily_weekly_monthly_periods(self):
        measurements = [
            ("2026-01-05", "80"),
            ("2026-01-06", "100"),
            ("2026-01-12", "120"),
            ("2026-02-02", "140"),
        ]
        for measured_date, glucose in measurements:
            app.create_measurement({
                "date": measured_date,
                "time": "08:00",
                "type": "Jejum",
                "glucose": glucose,
            })

        daily = app.get_trends(interval="daily")
        weekly = app.get_trends(interval="weekly")
        monthly = app.get_trends(interval="monthly")

        self.assertEqual(len(daily), 4)
        self.assertEqual([row["period"] for row in daily], [
            "2026-01-05", "2026-01-06", "2026-01-12", "2026-02-02",
        ])
        self.assertEqual(len(weekly), 3)
        self.assertEqual(weekly[0]["avg_glucose"], 90)
        self.assertEqual(len(monthly), 2)
        self.assertEqual(monthly[0]["avg_glucose"], 100)
        self.assertEqual(
            app.get_trends(
                {"from": "2026-01-06", "to": "2026-01-12"},
                interval="daily",
            )[-1]["period"],
            "2026-01-12",
        )

    def test_trends_reject_unknown_interval(self):
        with self.assertRaises(ValueError):
            app.get_trends(interval="yearly")

    def test_trend_view_builds_line_and_bar_charts(self):
        data = [
            {"period": "2026-01-05", "avg_glucose": 90.0, "count": 1},
            {"period": "2026-01-06", "avg_glucose": 105.0, "count": 2},
        ]
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.current_filters = {}
        view.trend_interval = "daily"
        view.trend_chart_type = "line"

        with patch.object(app, "get_trends", return_value=data):
            line_chart = view.build_trends_chart().controls[1]
            view.trend_chart_type = "bar"
            bar_chart = view.build_trends_chart().controls[1]

        self.assertIsInstance(line_chart, app.LineChart)
        self.assertIsInstance(bar_chart, app.BarChart)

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

    def test_glucose_label_uses_clinical_70_threshold(self):
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        self.assertEqual(view.glucose_label(69), "Hipoglicemia")
        self.assertEqual(view.glucose_label(70), "Normal")
        self.assertEqual(view.glucose_label(100), "Normal")

    def test_pdf_supports_multipage_and_winansi_accents(self):
        dest = os.path.join(self.temp_dir.name, "relatorio.pdf")
        rows = [
            {
                "date": "2026-12-14",
                "time": "08:00",
                "type": "Jejum",
                "glucose": 95,
                "notes": f"Observação número {i}",
            }
            for i in range(60)
        ]
        summary = {"total": 60, "avg_glucose": 95.0, "hba1c_estimated": 4.9, "pct_in_target": 100}
        app.generate_simple_pdf(dest, "Relatório mensal - 12/2026", summary, rows)

        with open(dest, "rb") as f:
            raw = f.read()
        self.assertTrue(raw.startswith(b"%PDF-1.4"))
        self.assertIn(b"/Encoding /WinAnsiEncoding", raw)
        self.assertIn(b"/Count 2", raw)
        self.assertIn("Medições: 60".encode("cp1252"), raw)
        self.assertTrue(raw.rstrip().endswith(b"%%EOF"))

    def test_update_backup_menu_retains_pdf_report_option(self):
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.backup_menu = app.ft.PopupMenuButton(items=[])
        with patch.object(view.backup_menu, "update"):
            view.update_backup_menu()
        labels = [getattr(item, "content", None) for item in view.backup_menu.items]
        self.assertIn("Emitir Relatório PDF...", labels)


if __name__ == "__main__":
    unittest.main()
