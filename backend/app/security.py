LOCAL_OWNER_ID = "local-user"


def get_owner_id() -> str:
    """Single-user mode: all data belongs to one local owner."""
    return LOCAL_OWNER_ID
