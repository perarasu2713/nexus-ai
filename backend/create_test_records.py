
from pathlib import Path

from app.database import SessionLocal
from app.models.user import User
from app.models.workspace import Workspace
from app.models.document import Document


def create_test_records():
    db = SessionLocal()

    try:
        # 1. Create or reuse a test user
        user = db.query(User).filter_by(
            email="nexus-ai-test@example.com"
        ).first()

        if user is None:
            user = User(
                full_name="NEXUS AI Test User",
                email="nexus-ai-test@example.com",
                password_hash="TEST_ONLY_NOT_FOR_LOGIN",
            )
            db.add(user)
            db.flush()

        # 2. Create or reuse a workspace
        workspace = db.query(Workspace).filter_by(
            name="NEXUS AI Test Workspace",
            owner_id=user.id,
        ).first()

        if workspace is None:
            workspace = Workspace(
                name="NEXUS AI Test Workspace",
                description="Development workspace for testing document embeddings.",
                owner_id=user.id,
            )
            db.add(workspace)
            db.flush()

        # 3. Locate our existing sample PDF
        pdf_path = (
            Path(__file__).resolve().parent
            / "test_documents"
            / "sample.pdf"
        )

        if not pdf_path.exists():
            raise FileNotFoundError(
                f"Sample PDF not found: {pdf_path}"
            )

        # 4. Create or reuse a document record
        document = db.query(Document).filter_by(
            filename="sample.pdf",
            workspace_id=workspace.id,
        ).first()

        if document is None:
            document = Document(
                filename="sample.pdf",
                file_type="pdf",
                file_size=pdf_path.stat().st_size,
                storage_path=str(pdf_path),
                workspace_id=workspace.id,
                uploaded_by=user.id,
            )
            db.add(document)
            db.flush()

        db.commit()

        print("\n====================================")
        print(" NEXUS AI TEST RECORDS")
        print("====================================")
        print("User ID:", user.id)
        print("Workspace ID:", workspace.id)
        print("Document ID:", document.id)
        print("Document:", document.filename)
        print("File size:", document.file_size, "bytes")
        print("Status: SUCCESS")
        print("====================================")

    except Exception as error:
        db.rollback()
        print("\nTEST RECORD CREATION FAILED")
        print("Error:", error)

    finally:
        db.close()


if __name__ == "__main__":
    create_test_records()
