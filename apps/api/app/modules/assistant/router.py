"""Assistant routes. Chat never changes data; confirm runs one proposal."""

from fastapi import APIRouter, Depends, Request

from app.modules.assistant.schemas import AssistantInfo, ChatIn, ChatOut, ProposalOut
from app.modules.assistant.service import AssistantService
from app.shared.module_routes import attach_boundary
from app.shared.users import current_user, household_reader, household_writer

router = APIRouter()
attach_boundary(router, "assistant")


def _service(request: Request) -> AssistantService:
    return request.app.state.assistant


@router.get("/info", response_model=AssistantInfo)
def info(request: Request, user_id: int = Depends(household_reader)) -> AssistantInfo:
    return _service(request).info()


@router.post("/chat", response_model=ChatOut)
def chat(request: Request, body: ChatIn, user_id: int = Depends(household_writer)) -> ChatOut:
    return _service(request).chat(user_id, body)


@router.get("/proposals", response_model=list[ProposalOut])
def pending(request: Request, user_id: int = Depends(household_reader)) -> list[ProposalOut]:
    return _service(request).pending(user_id)


@router.post("/proposals/{proposal_id}/confirm", response_model=ProposalOut)
def confirm(request: Request, proposal_id: str, user_id: int = Depends(household_writer)) -> ProposalOut:
    return _service(request).confirm(user_id, proposal_id)


@router.post("/proposals/{proposal_id}/reject", response_model=ProposalOut)
def reject(request: Request, proposal_id: str, user_id: int = Depends(household_writer)) -> ProposalOut:
    return _service(request).reject(user_id, proposal_id)
