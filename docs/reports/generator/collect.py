"""Run a build_rX.py script with a recording Builder and return its sections (used to assemble Report 7)."""
import os, sys, types, runpy
import docx
from docx.text.paragraph import Paragraph

HERE = os.path.dirname(os.path.abspath(__file__))


class Recorder:
    def __init__(self, template):
        d = docx.Document(template)
        self._heads = [p.text.strip() for p in d.paragraphs if p.style is not None and p.style.name.startswith("Heading") and p.text.strip()]
        self.ops = []          # ("fill", heading, blocks) | ("rename", old, new) | ("append", heading, blocks)
        self.n_fig = self.n_tab = 0

    def headings(self):
        return list(self._heads)

    def fill(self, heading, blocks):
        self.ops.append(("fill", heading, blocks))

    def rename_heading(self, old, new):
        self.ops.append(("rename", old, new))
        self._heads = [new if h == old else h for h in self._heads]

    def append_after(self, heading, blocks):
        self.ops.append(("append", heading, blocks))

    def cover(self, *a, **k):
        pass

    def record_of_changes(self, *a, **k):
        pass

    def check_clean(self):
        return []

    def save(self, *a, **k):
        pass


def collect(script):
    import docbuild as real
    fake = types.ModuleType("docbuild")
    holder = {}

    class B(Recorder):
        def __init__(self, template):
            super().__init__(template)
            holder["b"] = self
    fake.Builder = B
    saved_mod, saved_argv, saved_cwd = sys.modules.get("docbuild"), sys.argv, os.getcwd()
    sys.modules["docbuild"] = fake
    sys.argv = [script, os.devnull]
    os.chdir(HERE)
    try:
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()):
            runpy.run_path(os.path.join(HERE, script), run_name="__main__")
    finally:
        sys.modules["docbuild"] = saved_mod if saved_mod is not None else real
        sys.argv = saved_argv
        os.chdir(saved_cwd)
    return holder["b"].ops
