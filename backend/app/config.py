import os

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config=SettingsConfigDict(env_file=os.path.join(os.path.dirname(os.path.dirname(__file__)),".env"),extra="ignore")
    database_url :str
    jwt_secret:str
    jwt_algorithm:str="HS256"
    access_token_minutes:int=720
    allow_registration:bool=True
    registration_code:str=""
    cors_origins:list[str]=["http://localhost:3000"]

    embedding_model :str="intfloat/multilingual-e5-base"
    embedding_dim : int =768
    reranker_model:str="BAAI/bge-reranker-v2-m3"

    retrieve_k :int=15

    default_top_k:int =5
    use_hybrid:bool=False

    max_upload_mb: int = 20

    llm_provider:str='ollama'

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:31b-cloud"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    @field_validator("jwt_secret")
    @classmethod
    def _secret_long_enough(cls,value:str)->str:
        if len(value)<32:
            raise ValueError("JWT_SECRET must be " \
            "at least 32 characters")
        return value
settings = Settings()