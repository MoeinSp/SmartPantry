import ast
from pathlib import Path

from app.modules.registry import MODULES

_API_ROOT = Path(__file__).resolve().parents[1]
_MODULES_ROOT = _API_ROOT / "app" / "modules"


def _imported_module_names(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    found: set[str] = set()
    for node in ast.walk(tree):
        modules: list[str] = []
        if isinstance(node, ast.ImportFrom) and node.module:
            modules.append(node.module)
        elif isinstance(node, ast.Import):
            modules.extend(alias.name for alias in node.names)
        for module in modules:
            parts = module.split(".")
            if len(parts) >= 3 and parts[0] == "app" and parts[1] == "modules":
                found.add(parts[2])
    return found


def test_module_packages_match_the_registry() -> None:
    packages = {
        path.name
        for path in _MODULES_ROOT.iterdir()
        if path.is_dir() and (path / "__init__.py").is_file()
    }
    assert packages == {module.name for module in MODULES}


def test_cross_module_imports_follow_depends_on() -> None:
    allowed = {module.name: set(module.depends_on) for module in MODULES}
    for module_name, dependencies in allowed.items():
        package = _MODULES_ROOT / module_name
        for path in package.rglob("*.py"):
            imported = _imported_module_names(path) - {module_name}
            assert imported <= dependencies, f"{path} imports {imported - dependencies}"


def test_dependency_graph_has_no_cycle() -> None:
    graph = {module.name: set(module.depends_on) for module in MODULES}
    visiting: set[str] = set()
    visited: set[str] = set()

    def walk(name: str) -> None:
        if name in visited:
            return
        if name in visiting:
            raise AssertionError(f"cycle at {name}")
        visiting.add(name)
        for dependency in graph[name]:
            assert dependency in graph, dependency
            walk(dependency)
        visiting.remove(name)
        visited.add(name)

    for module_name in graph:
        walk(module_name)
