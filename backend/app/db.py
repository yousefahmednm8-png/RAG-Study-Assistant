from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import settings

engine=create_engine(settings.database_url,pool_pre_ping=True)
SessionLocal=sessionmaker(bind=engine,expire_on_commit=False)

def get_db():
    """One session per request; rolled back automatically if not committed."""
    with SessionLocal() as db:
        yield db