import os
import sys
import tempfile
from pathlib import Path

# Use a throwaway database for every test run, before the app is imported.
_tmp = tempfile.mkdtemp(prefix="onespace-test-")
os.environ["ONESPACE_DATA_DIR"] = _tmp
os.environ["ONESPACE_TICK_SECONDS"] = "0"
os.environ["ONESPACE_ADMIN_EMAIL"] = "owner@agency.test"
os.environ["ONESPACE_ADMIN_NAME"] = "Owner Admin"
os.environ["ONESPACE_FRONTEND_DIST"] = str(Path(_tmp) / "no-frontend")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
