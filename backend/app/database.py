from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from app.config import settings

db_url = settings.DATABASE_URL

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
    engine = create_engine(db_url, connect_args=connect_args, echo=False)
else:
    # Render / Supabase compatibility: normalize 'postgres://' -> 'postgresql://'
    clean_url = db_url
    if clean_url.startswith("postgres://"):
        clean_url = clean_url.replace("postgres://", "postgresql://", 1)

    # Supabase requires SSL; ensure sslmode=require when connecting to Supabase hosts
    if ("supabase.co" in clean_url or "pooler.supabase.com" in clean_url) and "sslmode=" not in clean_url:
        sep = "&" if "?" in clean_url else "?"
        clean_url = f"{clean_url}{sep}sslmode=require"

    # Transaction pooler (port 6543) rejects startup '-c statement_timeout' options
    pg_connect_args = {} if ":6543/" in clean_url else {"options": "-c statement_timeout=15000"}

    # Tuned for Render/Supabase pooled connections (max 10 connections per process)
    pool_kwargs = dict(
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=5,
        pool_timeout=20,
        connect_args=pg_connect_args,
        echo=False,
    )

    try:
        psycopg2_url = clean_url.replace("postgresql://", "postgresql+psycopg2://", 1)
        engine = create_engine(psycopg2_url, **pool_kwargs)
    except Exception:
        try:
            psycopg3_url = clean_url.replace("postgresql://", "postgresql+psycopg://", 1)
            engine = create_engine(psycopg3_url, **pool_kwargs)
        except Exception:
            engine = create_engine(clean_url, **pool_kwargs)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
