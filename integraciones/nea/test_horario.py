import asyncio
import json

import httpx
import pytest

from app.llm import LlmReply, ToolCall
from tests.conftest import crm_context, despachar, mock_crm_basics


DESDE = "el lunes 7 de diciembre a partir de las 9:00 a. m."


@pytest.mark.parametrize("horario", [
    None,
    {"staffOpen": True, "nextOpeningLabel": None},
    {"staffOpen": False, "nextOpeningLabel": DESDE},
])
async def test_despedida_usa_horario_antes_de_traspasar(ctx, client, respx_mock, horario):
    rutas = mock_crm_basics(respx_mock)
    contexto = crm_context()
    if horario is not None:
        contexto["routing"] = horario
    rutas["context"].mock(return_value=httpx.Response(200, json=contexto))
    desde = horario and horario["nextOpeningLabel"]
    despedida = "Con gusto le dejo tu consulta al equipo."
    if desde:
        despedida += f" Podrán retomar tu conversación {desde}"
    ctx.llm.replies = [
        LlmReply(content=None, tool_calls=[ToolCall(id="tc1", name="handoff", arguments={"reason": "pidió humano"})]),
        LlmReply(content=despedida),
    ]

    await despachar(client, ctx, text="Quisiera hablar con alguien del equipo")
    await asyncio.sleep(0.25)

    mensajes = ctx.llm.calls[-1]["messages"]
    respuesta = next(json.loads(mensaje["content"]) for mensaje in mensajes if mensaje["role"] == "tool")
    assert respuesta.get("el_equipo_puede_retomar") == desde
    assert rutas["messages"].call_count == 1
    assert json.loads(rutas["messages"].calls[0].request.content)["text"] == despedida
    orden = [str(llamada.request.url.path) for llamada in respx_mock.calls]
    assert orden.index("/api/bot/messages") < orden.index("/api/bot/handoff")
