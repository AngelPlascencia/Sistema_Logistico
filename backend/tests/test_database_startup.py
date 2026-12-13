import importlib
import unittest
from unittest.mock import MagicMock, patch

from sqlalchemy.exc import OperationalError, ProgrammingError

from app.database import wait_for_database


class DatabaseStartupTests(unittest.TestCase):
    @staticmethod
    def operational_error():
        return OperationalError(None, None, Exception("failed to resolve host 'db'"))

    @patch("app.database.time.sleep")
    @patch("app.database.engine")
    def test_recovers_after_temporary_dns_failure(self, engine, sleep):
        connection = MagicMock()
        engine.connect.side_effect = [self.operational_error(), self.operational_error(), connection]

        wait_for_database(max_attempts=3, retry_delay=2)

        self.assertEqual(engine.connect.call_count, 3)
        self.assertEqual(sleep.call_count, 2)
        sleep.assert_called_with(2)
        statement = connection.__enter__.return_value.execute.call_args.args[0]
        self.assertEqual(str(statement), "SELECT 1")
        connection.__exit__.assert_called_once()

    @patch("app.database.time.sleep")
    @patch("app.database.engine")
    def test_retries_when_connection_opens_but_probe_fails(self, engine, sleep):
        connection = engine.connect.return_value.__enter__.return_value
        connection.execute.side_effect = [self.operational_error(), None]

        wait_for_database(max_attempts=2)

        self.assertEqual(engine.connect.call_count, 2)
        self.assertEqual(engine.connect.return_value.__exit__.call_count, 2)
        sleep.assert_called_once_with(2)

    @patch("app.database.time.sleep")
    @patch("app.database.engine")
    def test_exhaustion_preserves_error_and_does_not_sleep_again(self, engine, sleep):
        error = self.operational_error()
        engine.connect.side_effect = error

        with self.assertRaises(OperationalError) as result:
            wait_for_database(max_attempts=3)

        self.assertIs(result.exception, error)
        self.assertEqual(engine.connect.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    @patch("app.database.time.sleep")
    @patch("app.database.engine")
    def test_programming_errors_are_not_retried(self, engine, sleep):
        engine.connect.side_effect = ProgrammingError(None, None, Exception("Invalid SQL"))

        with self.assertRaises(ProgrammingError):
            wait_for_database()

        engine.connect.assert_called_once()
        sleep.assert_not_called()

    def test_bootstrap_is_not_executed_when_database_never_becomes_ready(self):
        # Importing main exercises the actual order, including router imports.
        with patch("app.database.wait_for_database", side_effect=self.operational_error()), \
             patch("app.database.Base.metadata.create_all") as create_tables, \
             patch("app.db_patches.apply_runtime_patches") as apply_patches, \
             patch("app.security.ensure_bootstrap_admin") as bootstrap_admin:
            with self.assertRaises(OperationalError):
                importlib.import_module("app.main")
            create_tables.assert_not_called()
            apply_patches.assert_not_called()
            bootstrap_admin.assert_not_called()


if __name__ == "__main__":
    unittest.main()
