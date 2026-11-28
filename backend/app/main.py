import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import auth, chat, documents
from app.config import settings
from app.db import engine
from app.models import Base
from app.services import embeddings, reranker

logging.basicConfig(level=logging.INFO)

allow_headers=["Authorization", "Content-Type"]

@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    embeddings.warm_up()
    reranker.warm_up()
    yield


app = FastAPI(title="RAG Study Assistant API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(chat.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/")
def root():
    return {"status": "ok", "service": "RAG Study Assistant API"}


@app.get("/v1/models")
def list_models():
    return {"data": [], "object": "list"}
