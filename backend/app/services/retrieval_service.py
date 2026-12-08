import re

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.embedding_service import generate_embedding


def search_document_chunks(
    db: Session,
    query: str,
    workspace_id: str,
    document_id=None,
    top_k: int = 3
) -> list:
    """
    Secure hybrid document retrieval.

    Only documents whose processing completed are searched.

    All searches are restricted to the supplied workspace.

    1. Semantic vector search.
    2. Keyword search.
    3. Hybrid ranking.
    4. Small-document retrieval.
    """

    if not workspace_id:
        raise ValueError("Workspace ID is required.")

    if not query or not query.strip():
        raise ValueError("Search query cannot be empty.")

    if top_k < 1 or top_k > 20:
        raise ValueError("top_k must be between 1 and 20.")

    query = query.strip()

    keyword_terms = re.findall(r"[A-Za-z0-9]+", query)
    keyword_query = " | ".join(keyword_terms)

    if not keyword_query:
        raise ValueError(
            "Search query contains no searchable terms."
        )

    # Generate semantic query embedding
    query_embedding = generate_embedding(query)

    if len(query_embedding) != 384:
        raise ValueError("Invalid embedding dimension.")

    vector_string = "[" + ",".join(
        str(float(value)) for value in query_embedding
    ) + "]"

    params = {
        "workspace_id": str(workspace_id),
        "query_vector": vector_string,
        "keyword_query": keyword_query,
        "top_k": top_k,
    }

    # Every retrieval must belong to this workspace.
    document_filter = ""

    if document_id is not None:
        document_filter = "AND d.id = CAST(:document_id AS uuid)"
        params["document_id"] = str(document_id)

    # Small-document mode: retrieve all chunks
    # only from documents in the authorized workspace.
    if document_id is not None:

        document_chunk_count = db.execute(
            text("""
                SELECT COUNT(*)
                FROM public.document_chunks dc
                JOIN public.documents d
                    ON dc.document_id = d.id
                WHERE d.workspace_id = CAST(
                    :workspace_id AS uuid
                )
                  AND d.id = CAST(:document_id AS uuid)
                  AND d.status = 'completed'
            """),
            params
        ).scalar()

        if 0 < document_chunk_count <= 8:

            all_chunks = db.execute(
                text("""
                    SELECT
                        dc.id,
                        dc.document_id,
                        dc.content,
                        dc.chunk_index,
                        dc.page_number,
                        1 - (
                            dc.embedding <=> CAST(
                                :query_vector AS vector(384)
                            )
                        ) AS similarity_score

                    FROM public.document_chunks dc

                    JOIN public.documents d
                        ON dc.document_id = d.id

                    WHERE d.workspace_id = CAST(
                        :workspace_id AS uuid
                    )
                      AND d.id = CAST(
                        :document_id AS uuid
                    )
                      AND d.status = 'completed'
                      AND dc.embedding IS NOT NULL

                    ORDER BY dc.chunk_index ASC
                """),
                params
            ).fetchall()

            print(
                f"[NEXUS RETRIEVAL] "
                f"Workspace={workspace_id}, "
                f"Small document mode: "
                f"{len(all_chunks)} chunks retrieved."
            )

            return [
                {
                    "chunk_id": str(row.id),
                    "document_id": str(row.document_id),
                    "content": row.content,
                    "chunk_index": row.chunk_index,
                    "page_number": row.page_number,
                    "similarity_score": round(
                        float(row.similarity_score), 4
                    ),
                    "keyword_score": 0.0
                }
                for row in all_chunks
            ]

    # Secure semantic and keyword hybrid retrieval.
    # Both retrieval paths use the same workspace restriction.

    sql = """
        WITH semantic_results AS (
            SELECT
                dc.id,
                dc.document_id,
                dc.content,
                dc.chunk_index,
                dc.page_number,

                dc.embedding <=> CAST(
                    :query_vector AS vector(384)
                ) AS vector_distance

            FROM public.document_chunks dc

            JOIN public.documents d
                ON dc.document_id = d.id

            WHERE d.workspace_id = CAST(
                :workspace_id AS uuid
            )
              AND d.status = 'completed'
              AND dc.embedding IS NOT NULL
              {document_filter}

            ORDER BY dc.embedding <=> CAST(
                :query_vector AS vector(384)
            )

            LIMIT 30
        ),

        keyword_results AS (
            SELECT
                dc.id,

                ts_rank_cd(
                    to_tsvector('english', dc.content),
                    to_tsquery('english', :keyword_query)
                ) AS keyword_score

            FROM public.document_chunks dc

            JOIN public.documents d
                ON dc.document_id = d.id

            WHERE d.workspace_id = CAST(
                :workspace_id AS uuid
            )
              AND d.status = 'completed'
              AND to_tsvector('english', dc.content)
                  @@ to_tsquery('english', :keyword_query)
              {document_filter}

            ORDER BY keyword_score DESC

            LIMIT 30
        ),

        combined_results AS (
            SELECT
                s.id,
                s.document_id,
                s.content,
                s.chunk_index,
                s.page_number,

                1 - s.vector_distance AS similarity_score,

                COALESCE(k.keyword_score, 0)
                    AS keyword_score

            FROM semantic_results s

            LEFT JOIN keyword_results k
                ON k.id = s.id

            UNION

            SELECT
                dc.id,
                dc.document_id,
                dc.content,
                dc.chunk_index,
                dc.page_number,

                0.0 AS similarity_score,

                k.keyword_score

            FROM keyword_results k

            JOIN public.document_chunks dc
                ON dc.id = k.id

            WHERE NOT EXISTS (
                SELECT 1
                FROM semantic_results s
                WHERE s.id = k.id
            )
        )

        SELECT
            id,
            document_id,
            content,
            chunk_index,
            page_number,
            similarity_score,
            keyword_score,

            (
                0.65 * GREATEST(similarity_score, 0)
                + 0.35 * keyword_score
            ) AS final_score

        FROM combined_results

        ORDER BY final_score DESC

        LIMIT :top_k
    """

    sql = sql.format(
        document_filter=document_filter
    )

    results = db.execute(
        text(sql),
        params
    ).fetchall()

    print(
        f"[NEXUS HYBRID RETRIEVAL] "
        f"workspace_id={workspace_id}, "
        f"document_id={document_id}, "
        f"results={len(results)}"
    )

    return [
        {
            "chunk_id": str(row.id),
            "document_id": str(row.document_id),
            "content": row.content,
            "chunk_index": row.chunk_index,
            "page_number": row.page_number,
            "similarity_score": round(
                float(row.similarity_score), 4
            ),
            "keyword_score": round(
                float(row.keyword_score), 4
            ),
        }
        for row in results
    ]

