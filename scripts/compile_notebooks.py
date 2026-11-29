"""Compile-check every notebook in Databricks source format.

The files are plain Python with '# MAGIC' comment lines and
'# COMMAND ----------' separators, so py_compile works directly.
Exits non-zero if any notebook fails to compile.
"""
import py_compile
import sys
from pathlib import Path

failed = []
for path in sorted(Path("notebooks").glob("*.py")):
    try:
        py_compile.compile(str(path), doraise=True)
        print(f"OK   {path}")
    except py_compile.PyCompileError as exc:
        failed.append(path)
        print(f"FAIL {path}: {exc}")
if failed:
    sys.exit(1)
print("All notebooks compile.")
