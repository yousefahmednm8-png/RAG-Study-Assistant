import os

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config=SettingsConfigDict(env_file=os.path.join(os.path.dirname(os.path.dirname(__file__)),".env"),extra="ignore")
    database_url :str
    cors_origins:list[str]=["http://localhost:3000","http://localhost:3002","http://127.0.0.1:3002"]

    embedding_model :str="intfloat/multilingual-e5-base"
    embedding_dim : int =768
    reranker_model:str="BAAI/bge-reranker-v2-m3"

    retrieve_k :int=15

    default_top_k:int =5
    use_hybrid:bool=False

    max_upload_mb: int = 100

    llm_provider:str='ollama'

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:31b-cloud"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

settings = Settings()