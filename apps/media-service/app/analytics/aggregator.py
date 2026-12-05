from collections import defaultdict
from app.models.schemas import (
    AnalyticsAggregateRequest,
    AnalyticsAggregateResponse,
    ContentPerformanceItem,
)


def aggregate_viewing_analytics(req: AnalyticsAggregateRequest) -> AnalyticsAggregateResponse:
    by_content: dict[str, dict[str, object]] = defaultdict(
        lambda: {"plays": 0, "completes": 0, "errors": 0, "viewers": set()}
    )
    all_viewers: set[str] = set()
    total_plays = 0
    total_completes = 0
    total_errors = 0

    for ev in req.events:
        bucket = by_content[ev.content_id]
        if ev.user_id:
            all_viewers.add(ev.user_id)
            bucket["viewers"].add(ev.user_id)  # type: ignore[attr-defined]
        if ev.event_type == "PLAY_START":
            total_plays += 1
            bucket["plays"] = int(bucket["plays"]) + 1  # type: ignore[arg-type]
        elif ev.event_type == "COMPLETE":
            total_completes += 1
            bucket["completes"] = int(bucket["completes"]) + 1  # type: ignore[arg-type]
        elif ev.event_type == "ERROR":
            total_errors += 1
            bucket["errors"] = int(bucket["errors"]) + 1  # type: ignore[arg-type]

    top_items: list[ContentPerformanceItem] = []
    for cid, stats in by_content.items():
        plays = int(stats["plays"])  # type: ignore[arg-type]
        completes = int(stats["completes"])  # type: ignore[arg-type]
        errors = int(stats["errors"])  # type: ignore[arg-type]
        viewers = len(stats["viewers"])  # type: ignore[arg-type]
        comp_rate = round(min(1.0, completes / plays), 4) if plays > 0 else 0.0
        top_items.append(
            ContentPerformanceItem(
                content_id=cid,
                plays=plays,
                completes=completes,
                errors=errors,
                unique_viewers=viewers,
                completion_rate=comp_rate,
            )
        )

    top_items.sort(key=lambda item: (-item.plays, -item.completes, item.content_id))
    overall_completion = round(min(1.0, total_completes / total_plays), 4) if total_plays > 0 else 0.0
    error_rate = round(total_errors / max(1, len(req.events)), 4)

    return AnalyticsAggregateResponse(
        total_events=len(req.events),
        total_plays=total_plays,
        total_completes=total_completes,
        total_errors=total_errors,
        unique_viewers=len(all_viewers),
        overall_completion_rate=overall_completion,
        error_rate=error_rate,
        top_content=top_items[:20],
        metadata={"engine": "fastapi-python-aggregator-v1"},
    )
