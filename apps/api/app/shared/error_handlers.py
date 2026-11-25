"""One error shape for the whole API.

Body: {"detail": <message>, "code": <stable machine code>, "request_id": <id>}.
`detail` keeps its previous meaning so existing clients keep working; `code`
lets the app branch on errors without matching Persian text.
"""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.shared.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.shared.observability import REQUEST_ID_HEADER, current_request_id, logger

_CODES = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    413: "payload_too_large",
    422: "invalid_input",
    429: "rate_limited",
}


def error_body(status: int, detail: object, code: str | None = None) -> JSONResponse:
    request_id = current_request_id()
    return JSONResponse(
        status_code=status,
        content={
            "detail": detail,
            "code": code or _CODES.get(status, "server_error" if status >= 500 else "error"),
            "request_id": request_id,
        },
        headers={REQUEST_ID_HEADER: request_id},
    )


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        response = error_body(exc.status_code, exc.detail)
        for key, value in (exc.headers or {}).items():
            response.headers[key] = value
        return response

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        return error_body(422, jsonable_errors(exc), "invalid_input")

    # Domain errors that escape a router without explicit mapping.
    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError) -> JSONResponse:
        return error_body(404, exc.detail)

    @app.exception_handler(BadRequestError)
    async def _bad(_: Request, exc: BadRequestError) -> JSONResponse:
        return error_body(422, exc.detail)

    @app.exception_handler(ForbiddenError)
    async def _forbidden(_: Request, exc: ForbiddenError) -> JSONResponse:
        return error_body(403, exc.detail)

    @app.exception_handler(ConflictError)
    async def _conflict(_: Request, exc: ConflictError) -> JSONResponse:
        return error_body(409, exc.detail)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error", exc_info=exc)
        return error_body(500, "خطای داخلی سرور. دوباره تلاش کن.", "server_error")


def jsonable_errors(exc: RequestValidationError) -> list[dict]:
    # Drop `ctx`/`input`: they may hold non-JSON values or echo passwords.
    return [
        {"loc": list(err.get("loc", ())), "msg": err.get("msg", ""), "type": err.get("type", "")}
        for err in exc.errors()
    ]
