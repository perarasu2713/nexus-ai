
from sqlalchemy import inspect, text
from app.database import engine

expected_tables = [
    "users",
    "workspaces",
    "documents",
    "document_chunks",
    "conversations",
    "messages",
    "audit_logs",
]

print("\n====================================")
print(" NEXUS AI DATABASE VERIFICATION")
print("====================================")

try:
    inspector = inspect(engine)
    actual_tables = inspector.get_table_names(schema="public")

    print("\nTABLE VERIFICATION:")

    for table in expected_tables:
        if table in actual_tables:
            print(f"OK: {table}")
        else:
            print(f"MISSING: {table}")

    with engine.connect() as connection:
        result = connection.execute(
            text("""
                SELECT extversion
                FROM pg_extension
                WHERE extname = 'vector'
            """)
        )

        vector_version = result.scalar()

    print("\nPGVECTOR EXTENSION:")
    print(vector_version if vector_version else "NOT INSTALLED")

    if all(table in actual_tables for table in expected_tables) and vector_version:
        print("\nSTATUS: ALL CHECKS PASSED!")

    print("====================================\n")

except Exception as error:
    print("\nVERIFICATION FAILED")
    print("Error:", error)

finally:
    engine.dispose()
