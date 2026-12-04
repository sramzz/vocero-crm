"""Integra el horario de Vocero en la herramienta handoff de Nea 2.0.2."""

from pathlib import Path
import sys


def sustituir(archivo: Path, cambios: list[tuple[str, str]]) -> None:
    codigo = archivo.read_text(encoding="utf-8")
    for anterior, siguiente in cambios:
        if codigo.count(anterior) != 1:
            raise SystemExit(f"La integración de horario ya no coincide con {archivo.name}")
        codigo = codigo.replace(anterior, siguiente)
    compile(codigo, str(archivo), "exec")
    archivo.write_text(codigo, encoding="utf-8")


def integrar(carpeta: Path) -> None:
    sustituir(carpeta / "turn.py", [(
        "        etapas=etapas_siguientes(context),\n",
        "        etapas=etapas_siguientes(context),\n        horario_humano=context.get(\"routing\"),\n",
    )])
    sustituir(carpeta / "tools.py", [(
        "        etapas: list[str] | None = None,\n",
        "        etapas: list[str] | None = None,\n        horario_humano: dict[str, Any] | None = None,\n",
    ), (
        "        self.etapas: list[str] = list(etapas or [])\n",
        "        self.etapas: list[str] = list(etapas or [])\n"
        "        self._horario_humano = horario_humano if isinstance(horario_humano, dict) else {}\n",
    ), (
        '''        return {
            "ok": True,
            "nota": (
                "el pase a humano se ejecutará después de tu mensaje de despedida"
            ),
        }''',
        '''        resultado = {
            "ok": True,
            "nota": "el pase a humano se ejecutará después de tu mensaje de despedida",
        }
        if self._horario_humano.get("staffOpen") is False:
            desde = self._horario_humano.get("nextOpeningLabel")
            if isinstance(desde, str) and desde:
                resultado["el_equipo_puede_retomar"] = desde
                resultado["instrucciones"] = (
                    "Si te despides, escribe un solo mensaje cálido que reconozca lo que "
                    "necesita la persona y explique que le dejas su mensaje al equipo. "
                    "Integra literalmente el_equipo_puede_retomar en la frase sobre "
                    "cuándo podrá retomar el chat. Conserva el tono del negocio y evita "
                    "prometer una respuesta inmediata o afirmar que alguien ya lo tomó."
                )
        return resultado''',
    )])


if __name__ == "__main__":
    integrar(Path(sys.argv[1]))
