# Bugfix pin: the crash log used to grow without limit. Every launch appends a
# boot line, so an office install that runs for years could fill a small disk.
# force_log now moves the file aside once it passes CRASH_LOG_MAX_BYTES.
import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import main


def test_force_log_rolls_over_at_the_size_cap(tmp_path, monkeypatch):
    log = tmp_path / "PASADA_CRASH_LOG.txt"
    monkeypatch.setattr(main, "crash_log_path", str(log))
    monkeypatch.setattr(main, "CRASH_LOG_MAX_BYTES", 200)

    for _ in range(30):
        main.force_log("x" * 20)

    backup = tmp_path / "PASADA_CRASH_LOG.txt.1"
    assert backup.exists(), "the full log must move aside, not be deleted"
    assert log.exists(), "the live log keeps its path"
    # The cap is checked before a write, so the file can pass it by one line.
    assert log.stat().st_size <= 221
    assert backup.stat().st_size > 200
