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

    def test_glucose_label_uses_active_scale(self):
        # Active by default: Carlos base scale (Ideal 80-130).
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.active_scale = app.get_active_scale()
        self.assertEqual(view.glucose_label(69), "Hipoglicemia moderada")
        self.assertEqual(view.glucose_label(70), "Alerta de hipoglicemia")
        self.assertEqual(view.glucose_label(100), "Normoglicemia / No alvo")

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

    def test_date_mask_formats_valid_input_and_blocks_invalid(self):
        val, err, blocked = app.apply_date_mask("", "1")
        self.assertEqual((val, err, blocked), ("1", None, False))
        val, err, blocked = app.apply_date_mask("1", "16")
        self.assertEqual((val, err, blocked), ("16/", None, False))
        val, err, blocked = app.apply_date_mask("16/", "16/12")
        self.assertEqual((val, err, blocked), ("16/12/", None, False))
        val, err, blocked = app.apply_date_mask("", "16122026")
        self.assertEqual((val, err, blocked), ("16/12/2026", None, False))

        # Non-digit blocked immediately with explanation
        val, err, blocked = app.apply_date_mask("16/", "16/a")
        self.assertTrue(blocked)
        self.assertEqual(val, "16/")
        self.assertIn("números", err)

        # Invalid day / month / calendar date blocked immediately
        val, err, blocked = app.apply_date_mask("3", "32")
        self.assertTrue(blocked)
        self.assertEqual(val, "3")
        self.assertIn("Dia inválido", err)

        val, err, blocked = app.apply_date_mask("16/1", "16/13")
        self.assertTrue(blocked)
        self.assertEqual(val, "16/1")
        self.assertIn("Mês inválido", err)

        val, err, blocked = app.apply_date_mask("31/0", "31/04")
        self.assertTrue(blocked)
        self.assertEqual(val, "31/0")

        val, err, blocked = app.apply_date_mask("29/02/202", "29/02/2026")
        self.assertTrue(blocked)
        self.assertEqual(val, "29/02/202")
        self.assertIn("inexistente", err)

        # Leap year accepted
        val, err, blocked = app.apply_date_mask("29/02/202", "29/02/2024")
        self.assertFalse(blocked)
        self.assertEqual(val, "29/02/2024")

        # Deletion allowed smoothly
        val, err, blocked = app.apply_date_mask("16/12/", "16/12")
        self.assertFalse(blocked)
        self.assertEqual(val, "16/12")

    def test_time_mask_formats_valid_input_and_blocks_invalid(self):
        val, err, blocked = app.apply_time_mask("", "18")
        self.assertEqual((val, err, blocked), ("18:", None, False))
        val, err, blocked = app.apply_time_mask("", "1852")
        self.assertEqual((val, err, blocked), ("18:52", None, False))

        # Invalid hour / minute / non-digit blocked immediately
        val, err, blocked = app.apply_time_mask("", "3")
        self.assertTrue(blocked)
        self.assertEqual(val, "")
        self.assertIn("0, 1 ou 2", err)

        val, err, blocked = app.apply_time_mask("2", "24")
        self.assertTrue(blocked)
        self.assertEqual(val, "2")
        self.assertIn("00 e 23", err)

        val, err, blocked = app.apply_time_mask("18:", "18:6")
        self.assertTrue(blocked)
        self.assertEqual(val, "18:")
        self.assertIn("00–59", err)

        val, err, blocked = app.apply_time_mask("18:5", "18:5a")
        self.assertTrue(blocked)
        self.assertEqual(val, "18:5")

    def test_form_defaults_and_single_day_filter(self):
        app.create_measurement({
            "date": "2026-12-15",
            "time": "08:00",
            "type": "Jejum",
            "glucose": "90",
        })
        app.create_measurement({
            "date": "2026-12-16",
            "time": "09:00",
            "type": "Jejum",
            "glucose": "110",
        })

        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.page = None
        view.types = app.get_types()
        view.current_filters = {"from": None, "to": None}
        view.measurement_offset = 0
        view.sort_by = "date"
        view.sort_direction = "desc"
        view.tab_index = 0
        view.trend_interval = "daily"
        view.trend_chart_type = "line"

        view.build_date_picker()
        view.build_form()

        self.assertEqual(view.form_date.value, app.date.today().strftime("%d/%m/%Y"))
        self.assertRegex(view.form_time.value, r"^\d{2}:\d{2}$")

        with patch.object(view, "refresh_ui"):
            view.date_single.value = "16/12/2026"
            view.on_single_date_change("16/12/2026")

        self.assertEqual(view.current_filters, {"from": "2026-12-16", "to": "2026-12-16"})
        self.assertEqual(view.measurements_total, 1)
        self.assertEqual(view.measurements[0]["glucose"], 110)

    def test_trends_y_axis_labels_are_horizontal(self):
        data = [
            {"period": "2026-01-05", "avg_glucose": 95.0, "count": 1},
            {"period": "2026-01-06", "avg_glucose": 185.0, "count": 2},
        ]
        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.current_filters = {}
        view.trend_interval = "daily"
        view.trend_chart_type = "line"

        with patch.object(app, "get_trends", return_value=data):
            line_chart = view.build_trends_chart().controls[1]
            view.trend_chart_type = "bar"
            bar_chart = view.build_trends_chart().controls[1]

        for chart in (line_chart, bar_chart):
            self.assertGreaterEqual(chart.left_axis.label_size, 50)
            self.assertGreater(len(chart.left_axis.labels), 0)
            first_label = chart.left_axis.labels[0].label
            self.assertIsInstance(first_label, app.ft.Container)
            self.assertTrue(first_label.content.no_wrap)
            self.assertEqual(first_label.content.max_lines, 1)

    def test_summary_and_cards_include_daily_metrics(self):
        app.create_measurement({
            "date": "2026-12-10",
            "time": "08:00",
            "type": "Jejum",
            "glucose": "90",
        })
        app.create_measurement({
            "date": "2026-12-10",
            "time": "12:00",
            "type": "Almoço",
            "glucose": "110",
        })
        app.create_measurement({
            "date": "2026-12-11",
            "time": "08:00",
            "type": "Jejum",
            "glucose": "200",
        })

        summary = app.get_summary({})
        self.assertEqual(summary["total"], 3)
        self.assertEqual(summary["days_with_measurements"], 2)
        self.assertEqual(summary["avg_measurements_per_day"], 1.5)
        # Day 1 avg = 100, Day 2 avg = 200 -> mean of daily averages = 150.0
        self.assertEqual(summary["avg_daily_glucose"], 150.0)

        view = app.SugarControlApp.__new__(app.SugarControlApp)
        view.page = app.ft.Page
        view.summary = summary
        view.recent_measurements = []
        view.measurements = []
        view.measurements_total = 0
        view.measurement_offset = 0
        view.tab_index = 0
        view.summary_cards = app.ft.Row()
        view.recent_measurements_list = app.ft.ListView()
        view.measurements_list = app.ft.ListView()
        view.measurements_page_label = app.ft.Text()
        view.previous_page_button = app.ft.IconButton(icon=app.ft.Icons.CHEVRON_LEFT)
        view.next_page_button = app.ft.IconButton(icon=app.ft.Icons.CHEVRON_RIGHT)
        view.overview_container = app.ft.Column()
        view.tab_content = app.ft.Container()
        view.backup_menu = app.ft.PopupMenuButton(items=[])

        with patch.object(view, "update_backup_menu"), patch.object(view, "page") as mock_page:
            view.refresh_ui()
            mock_page.update.assert_called_once()

        titles = [
            card_ctrl.content.content.controls[0].value
            for card_ctrl in view.summary_cards.controls
        ]
        self.assertIn("Dias com Medições", titles)
        self.assertIn("Média Medições/Dia", titles)
        self.assertIn("Média Glicemia/Dia", titles)


if __name__ == "__main__":
    unittest.main()
