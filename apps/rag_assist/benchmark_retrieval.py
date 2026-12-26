import argparse
import statistics
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional, Sequence

from manual_assistant import (
    EmbeddingSearchCache,
    SearchResult,
    open_database,
    search_chunks,
)
from ollama_client import OllamaClient


@dataclass(frozen=True)
class BenchmarkCase:
    query: str
    expected_manual_substring: str
    expected_terms: tuple[str, ...] = ()
    categories: Optional[tuple[str, ...]] = None


@dataclass
class CaseOutcome:
    query: str
    hit: bool
    rank: Optional[int]
    reciprocal_rank: float
    latency_ms: float
    top_manual: str


@dataclass
class BenchmarkReport:
    total_cases: int
    hits: int
    hit_rate: float
    mrr: float
    mean_latency_ms: float
    outcomes: list[CaseOutcome]


DEFAULT_BENCHMARK_CASES: tuple[BenchmarkCase, ...] = (
    BenchmarkCase(
        query="crown block working sheaves 1-1/2 diameter wire line",
        expected_manual_substring="02.Rig General Introduction_R1.pdf",
        expected_terms=("sheaves", "wire line"),
    ),
    BenchmarkCase(
        query="HPT1500 hand pump Enerpac receiving instructions shipping damage",
        expected_manual_substring="09400135_HPT1500 Hand Pump_Enerpac.pdf",
        expected_terms=("shipping damage",),
    ),
    BenchmarkCase(
        query="MS132 MS132-B tightening torque 0.8 1.2 Nm Pozidriv",
        expected_manual_substring="2CDC131022M6802l_MS132_MS132-B.pdf",
        expected_terms=("MS132",),
    ),
    BenchmarkCase(
        query="Tmax T5 1SDH000437R0001",
        expected_manual_substring="1SDH000437R0001.pdf",
        expected_terms=("Tmax T5",),
    ),
    BenchmarkCase(
        query="AF09-38 contactor relays NF accessories",
        expected_manual_substring="1SBC101027M6801_AF09-38",
        expected_terms=("AF", "contactor"),
    ),
    BenchmarkCase(
        query="SIRIUS 3RV motor starter protectors removing standard rails release slide",
        expected_manual_substring="manual_SIRIUS_circuit_breaker_3RV_en-US.pdf",
        expected_terms=("release slide",),
    ),
)


def _matches_case(result: SearchResult, case: BenchmarkCase) -> bool:
    target = case.expected_manual_substring.casefold()
    manual_match = (
        target in result.manual_name.casefold()
        or target in result.relative_path.casefold()
    )
    if not manual_match:
        return False
    if case.expected_terms:
        content_lower = result.content.casefold()
        return all(term.casefold() in content_lower for term in case.expected_terms)
    return True


def run_benchmark(
    connection,
    cases: Sequence[BenchmarkCase] = DEFAULT_BENCHMARK_CASES,
    *,
    limit: int = 6,
    embed_query_fn: Optional[Callable[[str], Sequence[float]]] = None,
    embedding_cache: Optional[EmbeddingSearchCache] = None,
) -> BenchmarkReport:
    outcomes: list[CaseOutcome] = []
    for case in cases:
        query_embedding = embed_query_fn(case.query) if embed_query_fn else None
        started = time.perf_counter()
        results = search_chunks(
            connection,
            case.query,
            query_embedding=query_embedding,
            limit=limit,
            embedding_cache=embedding_cache,
            categories=case.categories,
        )
        elapsed_ms = (time.perf_counter() - started) * 1000.0

        hit_rank: Optional[int] = None
        for idx, result in enumerate(results, start=1):
            if _matches_case(result, case):
                hit_rank = idx
                break

        rr = (1.0 / hit_rank) if hit_rank is not None else 0.0
        top_manual = (
            results[0].relative_path or results[0].manual_name if results else "(none)"
        )
        outcomes.append(
            CaseOutcome(
                query=case.query,
                hit=hit_rank is not None,
                rank=hit_rank,
                reciprocal_rank=rr,
                latency_ms=elapsed_ms,
                top_manual=top_manual,
            )
        )

    total = len(outcomes)
    hits = sum(1 for item in outcomes if item.hit)
    hit_rate = hits / total if total else 0.0
    mrr = statistics.mean(item.reciprocal_rank for item in outcomes) if total else 0.0
    mean_latency = statistics.mean(item.latency_ms for item in outcomes) if total else 0.0
    return BenchmarkReport(
        total_cases=total,
        hits=hits,
        hit_rate=hit_rate,
        mrr=mrr,
        mean_latency_ms=mean_latency,
        outcomes=outcomes,
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run a retrieval benchmark against the indexed equipment manuals."
    )
    parser.add_argument(
        "--db",
        default="data/manuals.sqlite3",
        help="Path to the SQLite index database.",
    )
    parser.add_argument("--top-k", type=int, default=6, help="Results per query.")
    parser.add_argument(
        "--hybrid",
        action="store_true",
        help="Include Ollama query embeddings (requires Ollama running locally).",
    )
    parser.add_argument("--ollama-url", default="http://127.0.0.1:11434")
    parser.add_argument("--embedding-model", default="nomic-embed-text")
    parser.add_argument(
        "--min-hit-rate",
        type=float,
        default=0.0,
        help="Optional minimum hit rate [0..1] required for exit code 0.",
    )
    args = parser.parse_args()

    db_path = Path(args.db).resolve()
    connection = open_database(db_path)
    cache = EmbeddingSearchCache(str(db_path)) if args.hybrid else None
    client: Optional[OllamaClient] = None
    embed_fn: Optional[Callable[[str], Sequence[float]]] = None

    try:
        if args.hybrid:
            client = OllamaClient(args.ollama_url, "llama3.2", args.embedding_model)
            embed_fn = lambda q: client.embed([q], is_query=True)[0]
            cache.get(connection)  # Warm cache before timing queries.

        report = run_benchmark(
            connection,
            limit=args.top_k,
            embed_query_fn=embed_fn,
            embedding_cache=cache,
        )
    finally:
        if client is not None:
            client.close()
        connection.close()

    mode = "hybrid" if args.hybrid else "keyword-only"
    print(
        f"Retrieval Benchmark ({mode}, top_k={args.top_k}): "
        f"{report.hits}/{report.total_cases} hits "
        f"(Hit@{args.top_k}={report.hit_rate:.1%}, MRR={report.mrr:.3f}, "
        f"mean={report.mean_latency_ms:.1f} ms)"
    )
    for outcome in report.outcomes:
        status = f"HIT@{outcome.rank}" if outcome.hit else "MISS"
        print(
            f"  [{status}] ({outcome.latency_ms:.1f} ms) {outcome.query!r} "
            f"-> {outcome.top_manual}"
        )

    return 0 if report.hit_rate >= args.min_hit_rate else 1


if __name__ == "__main__":
    raise SystemExit(main())
