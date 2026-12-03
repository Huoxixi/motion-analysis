"""Source-timed motion questions with an optional local, evidence-constrained composer.

The language model selects and orders verified findings. Measurements, caveats
and source frames remain attached to their original findings on the server.
"""

from functools import lru_cache
from http.client import HTTPConnection, HTTPException
import json
import math
import os
import re
from statistics import mean

from .paths import project_path
from .motion_review import review_saved_report
from .motion_repetitions import FLEXION, REACH, pulldown_review
from .motion_front_cycles import VERSION as FRONT_VERSION, _geometry, front_projection_cycles
from .squat_assessment import OBSERVATION_VERSION, low_windows, measure_observation
from .squat_practice_evaluation import VERSION as EVALUATION_VERSION


VIEWS = {"side": "侧面", "front": "正面"}
SIDES = {"left": "左", "right": "右"}
TASKS = {
    "bodyweight_squat",
    "goblet_squat",
    "lat_pulldown",
    "treadmill_run",
    "outdoor_run",
    "other",
}


def _dict(value):
    return value if isinstance(value, dict) else {}


def _number(value, low=-1e6, high=1e6):
    return type(value) in (float, int) and math.isfinite(value) and low <= value <= high


def _array(value, limit):
    if (
        not isinstance(value, list)
        or len(value) > limit
        or any(not isinstance(item, dict) for item in value)
    ):
        raise ValueError("invalid_motion_interpretation")
    return value


@lru_cache(maxsize=1)
def _knowledge():
    def config(name):
        return json.loads(project_path("configs/" + name).read_text("utf-8"))

    kb = config("motion-interpretation.json")
    sources = {row["id"]: row for row in config("motion-reference.json")["sources"]}
    for name in ("squat-angle-standards.json", "squat-foot-knowledge.json"):
        sources.update(config(name)["sources"])
    return kb, sources


def _local_plan(question, previous_topic, candidates):
    """Opt-in local-only Ollama. Forbid remote models, redirects and environment proxies."""
    model = os.environ.get("MOTION_OLLAMA_MODEL", "").strip()
    if not model or len(model) > 128 or "cloud" in model.lower():
        return None

    def post(path, body, timeout):
        client = HTTPConnection("127.0.0.1", 11434, timeout=timeout)
        try:
            client.request(
                "POST",
                path,
                json.dumps(body).encode(),
                {"Content-Type": "application/json"},
            )
            response = client.getresponse()
            if response.status != 200:
                return {}
            return _dict(json.loads(response.read(128 * 1024)))
        finally:
            client.close()

    try:
        meta = post("/api/show", {"model": model}, 1)
        if not meta or meta.get("remote_model") or meta.get("remote_host"):
            return None
        options = list(candidates)
        response = post(
            "/api/chat",
            {
                "model": model,
                "stream": False,
                "think": False,
                "options": {"temperature": 0, "num_predict": 64},
                "format": {
                    "type": "object",
                    "properties": {
                        "order": {
                            "type": "array",
                            "maxItems": 3,
                            "uniqueItems": True,
                            "items": {"type": "string", "enum": options},
                        }
                    },
                    "required": ["order"],
                    "additionalProperties": False,
                },
                "messages": [
                    {
                        "role": "system",
                        "content": "你是本地训练复盘编辑。根据用户问题和上一问的话题，从当前记录的候选结论中选取"
                        "能直接回答的一至三条，按先回答、再补充的顺序返回编号。多问合并；单项问题只选该项。"
                        "优先选择有证据的结论；问到缺测时选对应的缺测说明。每条限制随该条保留。"
                        "概览和相同内容的分项不要重复。无关问题返回空数组。",
                    },
                    {
                        "role": "user",
                        "content": json.dumps(
                            {
                                "question": question,
                                "previous_topic": previous_topic,
                                "findings": {
                                    key: {"text": r["answer"], "status": r["status"]}
                                    for key, r in candidates.items()
                                },
                            },
                            ensure_ascii=False,
                        ),
                    },
                ],
            },
            12,
        )
        order = _dict(
            json.loads(_dict(response.get("message")).get("content", "{}"))
        ).get("order")
        if (
            not isinstance(order, list)
            or len(order) > 3
            or any(not isinstance(key, str) or key not in candidates for key in order)
            or len(order) != len(set(order))
            or ("overview" in order and len(order) > 1)
        ):
            return None
        return order
    except (OSError, HTTPException, ValueError, TypeError, RecursionError):
        return None


def _intent(question, previous, rules):
    if any(
        term in question
        for term in (
            "受伤",
            "疼",
            "痛",
            "伤病",
            "康复",
            "诊断",
            "关节力",
            "重心压力",
            "疲劳",
            "累了",
            "减肥",
            "热量",
        )
    ):
        return "outside", "knowledge"
    if any(term in question for term in ("上次", "上一组", "昨天", "上周", "上个月")):
        return "history", "knowledge"
    if any(term in question for term in rules["compare"]["terms"]):
        return "compare", "knowledge"
    scored = [
        (max((len(t) for t in rule["terms"] if t in question), default=0), name)
        for name, rule in rules.items()
        if name != "overview"
    ]
    score, key = max(scored)
    if score:
        return key, "knowledge"
    if previous in rules and any(
        t in question
        for t in ("这次", "上一遍", "下一遍", "这遍", "为啥", "为什么", "依据", "呢")
    ):
        return previous, "knowledge"
    if any(t in question for t in rules["overview"]["terms"]):
        return "overview", "knowledge"
    return "unknown", "knowledge"


def _result(topic, answer, status="answered", evidence=(), sources=()):
    return {
        "topic": topic,
        "answer": answer,
        "status": status,
        "evidence": list(evidence),
        "sources": list(sources),
    }


def _evidence(row, label, view, parent=None, *, allow_unknown_view=False):
    frame, seconds = row.get("frame_id"), row.get("time")
    if (
        type(frame) is not int
        or frame < 0
        or not _number(seconds, 0)
        or (view not in VIEWS and not (allow_unknown_view and view is None))
    ):
        return []
    return [
        {
            "frame_id": frame,
            "time": seconds,
            "view": view,
            "label": label,
            "anchor_frame_id": parent if parent is not None else frame,
        }
    ]


def _squat_records(report):
    if "poses" in report:
        results = []
        for pose in _array(report["poses"], 150):
            ev = _dict(pose.get("evaluation"))
            if ev and any(
                ev.get(k) != pose.get(k) for k in ("frame_id", "time", "view")
            ):
                raise ValueError("mismatched_review_pose")
            results.append(
                {
                    **ev,
                    "frame_id": pose.get("frame_id"),
                    "time": pose.get("time"),
                    "track_id": pose.get("track_id"),
                    "view": pose.get("view"),
                    "complete": _dict(pose.get("action")).get("complete") is True,
                }
            )
    else:
        assessment = _dict(report.get("squat_assessment"))
        ev = _dict(assessment.get("practice_evaluation"))
        if ev.get("version") != EVALUATION_VERSION and report.get("samples"):
            choice = _dict(assessment.get("coaching_goal"))
            goal = (
                {k: choice.get(k) for k in ("id", "selected_by")}
                if choice.get("id")
                else None
            )
            assessment = review_saved_report(
                {"report": report, "goal": goal}, "local-interpretation"
            )
            ev = assessment["practice_evaluation"]
        samples = {
            s.get("frame_id"): s for s in _array(report.get("samples", []), 1801)
        }
        results = []
        for e in _array(ev.get("results", []), 1800):
            row = samples.get(e.get("frame_id"), {})
            if (
                row.get("source_seconds") != e.get("time")
                or row.get("view") != e.get("view")
                or row.get("reason")
            ):
                continue
            topics = []
            for t in _array(e.get("topics", []), 30):
                stamp = samples.get(t.get("frame_id"), {})
                if (
                    stamp.get("source_seconds") == t.get("time")
                    and stamp.get("view") == e.get("view")
                    and stamp.get("track_id") == row.get("track_id")
                    and not stamp.get("reason")
                ):
                    topics.append(t)
            results.append(
                {
                    **e,
                    "topics": topics,
                    "track_id": row.get("track_id"),
                    "complete": e.get("complete_observed") is True,
                }
            )
    valid = [e for e in results if _evidence(e, "", e.get("view"))]
    if len({e["frame_id"] for e in valid}) != len(valid):
        raise ValueError("duplicate_motion_pose")
    return sorted(valid, key=lambda e: e["time"])


def _find_topic(e, key):
    return next((t for t in _array(e.get("topics", []), 30) if t.get("id") == key), {})


def _topic_answer(key, e, rule, sources):
    t = _find_topic(e, key)
    values = _dict(t.get("values"))
    side = SIDES.get(e.get("reference_leg"), "")
    source_row = t
    status = "answered"
    answer = ""
    if key == "depth":
        a, image = values.get("thigh_ground_deg"), values.get("thigh_image_deg")
        if _number(a, -90, 90) and _dict(e.get("ground")).get("status") == "confirmed":
            answer = f"低位时大腿相对已确认的地面线为 {a:+.1f}°。"
            band = values.get("sensitivity")
            if (
                e.get("depth_goal") == "parallel"
                and e.get("complete_observed") is True
                and isinstance(band, list)
                and len(band) == 2
                and all(_number(v, -90, 90) for v in band)
                and band[0] <= a <= band[1]
            ):
                if any(band[0] <= cut <= band[1] for cut in (-8, 8)):
                    answer += "读数靠近所选目标的比较边界，先回看这一帧。"
                    status = "partial"
                else:
                    relation = "仍高于" if a > 8 else "已经低于" if a < -8 else "接近"
                    answer += f"按本次选择的平行目标，大腿{relation}平行位置。"
            else:
                answer += (
                    "这帧保留实测角度。比较平行目标还需要完整动作、目标选择和角度复核。"
                )
                status = "partial"
        elif _number(image, -90, 90):
            answer = f"低位时大腿与画面水平线相差 {abs(image):.1f}°。先确认地面方向，再判断是否蹲到平行。"
            status = "partial"
    elif key == "angle":
        angle = _dict(e.get("angle"))
        value = angle.get("internal_value")
        if _number(value, 0, 180):
            answer = f"低位时{side}膝的画面内角约 {value:.1f}°。站直时接近 180°，这项读数可以和自己同机位的录像对照。"
            source_row = e
    elif key == "toe_travel":
        value, low = values.get("maximum_observed_foot_lengths"), values.get("at_low")

        def relative(v):
            return (
                "与鞋尖大致齐平"
                if abs(v) < 0.005
                else f"在鞋尖{'前方' if v > 0 else '后方'}约 {abs(v):.2f} 个脚长"
            )

        if _number(value):
            answer = (
                f"在鞋跟、鞋尖和膝盖同时可见的帧里，{side}膝最靠前时{relative(value)}。"
            )
            answer += (
                f"低位那一帧，膝盖{relative(low)}。"
                if _number(low)
                else "低位那一帧的鞋尖没拍清，无法判断当时的位置。"
            )
            status = "answered" if _number(low) else "partial"
    elif key == "stance" and _number(values.get("heel_shoulder_ratio"), 0):
        answer = f"起始站姿中，两脚跟之间的画面距离约为肩宽的 {values['heel_shoulder_ratio']:.2f} 倍。下次固定相同机位，可以比较自己的站距有没有变化。"
    elif key == "heading":
        labels = [
            f"{name}脚鞋头在脚跟{values[s]}"
            for s, name in SIDES.items()
            if values.get(s) in ("内侧", "外侧")
        ]
        if labels:
            answer = (
                "起始站姿中，" + "，".join(labels) + "。这个读数描述正面画面里的方向。"
            )
    elif key == "knees":
        entries = []
        for phase in ("下蹲", "起身"):
            for s, name in SIDES.items():
                sample = _dict(_dict(values.get(phase)).get(s))
                for metric, label in [("out", "向外"), ("in", "向内")]:
                    v = sample.get(metric)
                    if _number(v, 0, 1000) and sample.get(metric + "_time") == t.get(
                        "time"
                    ):
                        entries.append(
                            (
                                v,
                                f"{phase}时，{name}膝相对同侧踝{label}移动约为该阶段起始肩宽的 {v:.1f}%。",
                            )
                        )
        if entries:
            answer = max(entries)[1] + "回看这个时刻前后的膝踝轨迹。"
    elif key == "tempo":
        phases = [
            f"{label} {_dict(values.get(label))['seconds']:.2f} 秒"
            for label in ("下蹲", "起身")
            if _number(_dict(values.get(label)).get("seconds"), 0, 300)
        ]
        if phases and _number(t.get("time"), 0):
            scope = f"{side}腿" if e["view"] == "side" and side else VIEWS[e["view"]]
            anchor = f"{t['time']:.2f} 秒的{scope}"
            answer = f"按{anchor}阶段转折复核，" + "，".join(phases) + "。"
            if len(phases) == 1:
                answer += "另一阶段的连续观测不足。"
                status = "partial"
    evidence = _evidence(source_row, rule["title"], e["view"], e["frame_id"])
    if not answer or not evidence:
        return _result(key, "这次没有足够的可用读数。" + rule["capture"], "unavailable")
    return _result(key, answer, status, evidence, sources)


def _ordinal(question):
    m = re.search(
        r"第\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})\s*[遍次个下]", question
    )
    if not m:
        return None
    word = m.group(1)
    if word.isdecimal():
        return int(word)
    digits = {
        "一": 1,
        "二": 2,
        "两": 2,
        "三": 3,
        "四": 4,
        "五": 5,
        "六": 6,
        "七": 7,
        "八": 8,
        "九": 9,
    }
    if "十" in word:
        a, b = word.split("十", 1)
        return digits.get(a, 1) * 10 + digits.get(b, 0)
    return digits.get(word, 0)


def _compare(reps, selected, question):
    phase = "下蹲" if any(w in question for w in ("下降", "下蹲", "蹲下")) else "起身"
    rules = _knowledge()[0]["topics"]
    metric = next(
        (
            key
            for key in ("toe_travel", "angle", "depth", "stance", "heading", "knees")
            if any(word in question for word in rules[key]["terms"])
        ),
        "tempo",
    )
    if metric in ("heading", "knees"):
        return _result(
            "compare",
            "膝足方向在每次动作里分别测量。请逐次查看同一阶段、同侧的关节轨迹。",
            "unavailable",
        )
    label, unit = {
        "tempo": (phase + "用时", "秒"),
        "depth": ("低位大腿对地面倾角", "°"),
        "angle": ("低位膝内角", "°"),
        "stance": ("站距与肩宽的比值", "倍"),
        "toe_travel": ("低位膝与鞋尖的画面距离", "个脚长"),
    }[metric]
    groups = {}
    for e in reps:
        if (
            e.get("complete") is not True
            or e.get("reference_leg") not in SIDES
            or type(e.get("track_id")) is not int
        ):
            continue
        group = (e["view"], e["reference_leg"], e["track_id"])
        if selected and group != (
            selected["view"],
            selected.get("reference_leg"),
            selected.get("track_id"),
        ):
            continue
        row = _find_topic(e, metric)
        values = _dict(row.get("values"))
        if metric == "tempo":
            value = _dict(values.get(phase)).get("seconds")
        elif metric == "depth":
            value = (
                values.get("thigh_ground_deg")
                if _dict(e.get("ground")).get("status") == "confirmed"
                else None
            )
        elif metric == "angle":
            row = e
            value = _dict(e.get("angle")).get("internal_value")
        elif metric == "stance":
            value = values.get("heel_shoulder_ratio")
        else:
            # The exact low point can differ from the maximum travel frame.
            row = e
            value = values.get("at_low")
        if _number(value) and _evidence(row, label, e["view"]):
            groups.setdefault(group, []).append((value, e, row))
    rows = max(groups.values(), key=len, default=[])
    if len(rows) < 6:
        return _result(
            "compare",
            "要比较前三次和最后三次，需要同一人、同一视角和同一测量侧至少六次完整且可读的动作。当前记录不足。",
            "unavailable",
        )
    first, last = rows[:3], rows[-3:]
    before, after = mean(x[0] for x in first), mean(x[0] for x in last)
    evidence = []
    for value, e, row in first + last:
        evidence += _evidence(
            row, f"{label} {value:.2f} {unit}", e["view"], e["frame_id"]
        )
    return _result(
        "compare",
        f"在同一视角、同一测量侧的 {len(rows)} 次完整可读动作中，前三次{label}平均 {before:.2f} {unit}，最后三次平均 {after:.2f} {unit}。两段平均值相差 {abs(after - before):.2f} {unit}。",
        evidence=evidence,
    )


def _current_pulldown_review(report, samples):
    config = _dict(report.get('config'))
    hz = config.get('analysis_hz', config.get('source_fps'))
    if not _number(hz, 1, 240) or not samples:
        return None
    rows = []
    for sample in samples:
        t, frame, owner = (sample.get(k) for k in ('source_seconds','frame_id','track_id'))
        if (not _number(t, 0) or type(frame) is not int or frame < 0 or
                rows and (rows[-1]['source_seconds'] >= t or rows[-1]['frame_id'] >= frame)):
            return None
        row = {k: sample.get(k) for k in ('source_seconds','frame_id','view','reason')}
        row['track_id'] = owner if type(owner) is int and owner > 0 else None
        row['side_measurements'] = {}
        for side in ('left', 'right'):
            arm = _dict(_dict(sample.get('side_measurements')).get(side))
            metrics = _dict(arm.get('metrics'))
            row['side_measurements'][side] = {'reason': arm.get('reason'), 'track_id': arm.get('track_id'),
                'metrics': {k: metrics[k] for k in (REACH, FLEXION) if _number(metrics.get(k))}}
        rows.append(row)
    return pulldown_review(rows, hz, config.get('side', 'auto'))


def _generic(task, topic, report, frame_id, ordinal=None):
    samples = _array(report.get("samples", []), 1801)
    by_time = {
        s.get("source_seconds"): s
        for s in samples
        if _number(s.get("source_seconds"), 0)
        and not s.get("reason")
        and s.get("view") in VIEWS
    }
    events = _array(report.get("events", []), 1801)
    if task == "lat_pulldown":
        rep = _dict(report.get("repetition_analysis"))
        events = _array(rep.get("events", events), 1801)
    if ordinal is not None and not 1 <= ordinal <= len(events):
        return _result(topic, "记录里找不到这个编号对应的动作。", "unavailable")
    if ordinal is not None:
        event = events[ordinal - 1]
    elif frame_id is not None:
        event = next(
            (
                event
                for event in events
                if by_time.get(event.get("peak", event.get("time")), {}).get("frame_id")
                == frame_id
            ),
            {},
        )
    else:
        event = next(iter(events), {})
    peak = event.get("peak", event.get("time"))
    sample = by_time.get(peak, {})
    evidence = _evidence(
        {"frame_id": sample.get("frame_id"), "time": peak},
        "动作时刻",
        sample.get("view"),
    )
    if topic not in ("overview", "count", "tempo", "angle"):
        return _result(
            topic,
            "当前动作的测量项目不覆盖这个问题。可以查看动作次数、节奏或已有的画面角度。",
            "unavailable",
        )
    if (
        task == "lat_pulldown"
        and topic in ("count", "overview")
        and all(
            type(rep.get(k)) is int and rep[k] >= 0
            for k in ("full", "short", "incomplete")
        )
    ):
        series = _dict(rep.get('bilateral_wrist_elbow_returns'))
        if series.get('version') == 'bilateral-wrist-elbow-returns-v1':
            measured = _current_pulldown_review(report, samples)
            if measured is None:
                return _result(topic, '原片腕肘观测不足，下拉次数待确认。', 'unavailable')
            rep = measured
            if rep['low_reach_only']:
                event = rep['low_wrist_movements'][0]
                evidence = _evidence({'frame_id':event['peak_frame_id'],'time':event['peak']}, '低位腕肘活动', event['view'])
                return _result(topic,'腕肘只在低位区间往返，上方起点缺少观测，下拉次数待确认。','partial',evidence)
            projected = rep['bilateral_wrist_elbow_returns']['events']
            if projected:
                unknown = sum(e['view'] is None for e in projected)
                observed = next((e for e in projected if e['view'] is None), projected[0])
                evidence = _evidence({'frame_id':observed['peak_frame_id'],'time':observed['peak']},
                                     '双侧腕肘往返', observed['view'], allow_unknown_view=True)
                answer = f"画面中双侧腕肘往返 {len(projected)} 次。"
                if unknown:
                    answer += f"其中 {unknown} 次机位待确认。"
                answer += (f"正侧面可读的下拉候选为 {rep['full']+rep['short']} 次。" if rep['full']+rep['short']
                           else '完整下拉次数待确认。')
                return _result(topic, answer, 'partial', evidence)
            if not rep['observed_samples']:
                return _result(topic, '原片腕肘观测不足，下拉次数待确认。', 'unavailable')
        return _result(
            topic,
            f"下拉记录里有 {rep['full']} 次完整行程候选、{rep['short']} 次短行程往返，另有 {rep['incomplete']} 段缺少动作边界。",
            evidence=evidence,
        )
    if task in ("treadmill_run", "outdoor_run") and topic in (
        "overview",
        "count",
        "tempo",
    ):
        count, rate = (
            report.get("candidate_ankle_alternations"),
            report.get("ankle_alternation_rate_per_minute"),
        )
        if type(count) is int and count >= 0:
            answer = f"这段记录到 {count} 次双踝交替候选。"
            if _number(rate, 0):
                answer += f"可读区间的交替频率约 {rate:.1f} 次/分。"
            return _result(
                topic,
                answer + "足底着地时刻未经确认，实际步数和步频仍待核对。",
                "partial",
                evidence,
            )
    if (
        task.endswith("squat")
        and topic in ("count", "overview")
        and type(report.get("candidate_cycles")) is int
    ):
        if report["candidate_cycles"] == 0:
            lows = _array(_dict(report.get("squat_assessment")).get("low_windows", []), 1800)
            if lows:
                return _result(topic, f"可以回看 {len(lows)} 个低位。下蹲或回起的边界不全，整组次数待确认。", "partial")
            return _result(topic, "当前侧面片段没有可确认的完整深蹲往返。", "partial")
        return _result(
            topic,
            f"侧面分析找到 {report['candidate_cycles']} 次深蹲往返候选。可以逐次回看动作边界。",
            evidence=evidence,
        )
    if topic == "tempo" and evidence:
        names = (
            (("拉下", "pull_seconds"), ("还原", "return_seconds"))
            if task == "lat_pulldown"
            else (("下蹲", "descent_seconds"), ("起身", "ascent_seconds"))
        )
        parts = [
            f"{label} {event[key]:.2f} 秒"
            for label, key in names
            if _number(event.get(key), 0, 300)
        ]
        if parts:
            return _result(
                topic,
                "这次动作的可读阶段为" + "，".join(parts) + "。",
                evidence=evidence,
            )
    if topic in ("angle", "overview"):
        row = next(
            (
                s
                for s in by_time.values()
                if frame_id is None or s.get("frame_id") == frame_id
            ),
            {},
        )
        metrics = _dict(row.get("metrics"))
        for key, label in [
            ("knee_flexion_deg", "膝屈曲角"),
            ("elbow_flexion_deg", "肘屈曲角"),
        ]:
            if _number(metrics.get(key), 0, 180):
                refs = _evidence(
                    {"frame_id": row.get("frame_id"), "time": row["source_seconds"]},
                    label,
                    row["view"],
                )
                return _result(
                    topic,
                    f"在 {row['source_seconds']:.2f} 秒的{VIEWS[row['view']]}画面，{label}约为 {metrics[key]:.1f}°。",
                    evidence=refs,
                )
    return _result(
        topic,
        "记录里缺少回答这个问题的连续测量。可以回看有效片段，或选择一段动作边界更完整的视频。",
        "unavailable",
    )


def interpret_motion(body):
    if not isinstance(body, dict) or set(body) - {
        "report",
        "question",
        "frame_id",
        "previous_topic",
    }:
        raise ValueError("invalid_motion_interpretation")
    report = _dict(body.get("report"))
    task = _dict(report.get("config")).get("task", report.get("task"))
    question = body.get("question")
    frame = body.get("frame_id")
    if (
        task not in TASKS
        or not isinstance(question, str)
        or not 1 <= len(question.strip()) <= 500
        or (frame is not None and (type(frame) is not int or frame < 0))
        or not isinstance(body.get("previous_topic", ""), str)
    ):
        raise ValueError("invalid_motion_interpretation")
    kb, source_index = _knowledge()
    rules = kb["topics"]
    previous = (
        body.get("previous_topic") if body.get("previous_topic") in rules else None
    )
    topic, engine = _intent(question, previous, rules)
    ordinal = _ordinal(question)
    unknown = _result(
        "unknown",
        "可以问这组做了几次、每次用了多久，或点选一个动作查看可测指标。",
        "unavailable",
    )
    if topic == "outside":
        response = _result(
            topic,
            "这段录像提供动作位置和阶段用时，无法从中确定身体感受、受力或伤病。可以具体问某次动作的深度、角度或节奏。",
            "unavailable",
        )
    elif topic == "history":
        response = _result(
            topic,
            "跨训练比较需要两份记录。打开训练记录，选择本次和上次，再核对动作、视角和测量口径。",
            "unavailable",
        )
    else:
        # Construct the numerical record at most once, even for several claims
        # from an older file whose evaluation must first be regenerated.
        @lru_cache(maxsize=1)
        def records():
            return _squat_records(report)

        @lru_cache(maxsize=None)
        def finding(key):
            if task != "bodyweight_squat":
                return _generic(task, key, report, frame, ordinal)
            return _squat_answer(
                key, report, question, frame, ordinal, rules, source_index, records
            )

        response = None
        if task == "bodyweight_squat" and topic in ("unknown", "tempo") and any(
            term in question for terms in rules["tempo"]["boundary_terms"].values() for term in terms
        ):
            timing = finding("tempo")
            if any(e["label"].endswith("双腿高位参考") for e in timing["evidence"]):
                response = timing
        if response is None and os.environ.get("MOTION_OLLAMA_MODEL", "").strip():
            candidates = {k: finding(k) for k in rules}
            order = _local_plan(question, previous, candidates)
            if order:
                parts = [candidates[k] for k in order]
                statuses = {p["status"] for p in parts}
                evidence = {
                    (e["frame_id"], e["time"], e["label"]): e
                    for p in parts
                    for e in p["evidence"]
                }
                sources = {s["id"]: s for p in parts for s in p["sources"]}
                response = _result(
                    order[0],
                    " ".join(p["answer"] for p in parts),
                    next(iter(statuses)) if len(statuses) == 1 else "partial",
                    evidence.values(),
                    sources.values(),
                )
                response["claim_ids"] = order
                engine = "local_llm"
        if response is None:
            response = unknown if topic == "unknown" else finding(topic)
    return {**response, "engine": engine, "knowledge_version": kb["version"]}


def _front_count_evidence(report):
    assessment = _dict(report.get("squat_assessment"))
    series = _dict(assessment.get("front_projection_cycles"))
    events = _array(series.get("events", []), 1800)
    if not events:
        return []
    samples = {
        row["frame_id"]: row for row in _array(report.get("samples", []), 1801)
        if type(row.get("frame_id")) is int and row.get("view") == "front" and not row.get("reason")
    }
    confirmed = {}
    for event in events:
        owner = event.get("track_id")
        if type(owner) is not int or owner <= 0 or event.get("view") != "front":
            continue
        times = [event.get(key) for key in ("start", "peak", "end")]
        frames = [event.get(key) for key in ("start_frame_id", "peak_frame_id", "end_frame_id")]
        if not all(_number(t, 0) for t in times) or not times[0] < times[1] < times[2]:
            continue
        if not all(type(f) is int and f in samples for f in frames) or not frames[0] < frames[1] < frames[2]:
            continue
        if any(samples[f].get("source_seconds") != t or samples[f].get("track_id") != owner
               for f, t in zip(frames, times)):
            continue
        confirmed[frames[1]] = _evidence({"frame_id": frames[1], "time": times[1]}, "正面往返低位", "front")[0]
    return sorted(confirmed.values(), key=lambda row: row["time"])


def _observed_projection_timing(report, selected, question, boundary_terms):
    """Independently reproduce the proposed bounds before using them in an answer."""
    series = _dict(_dict(report.get("squat_assessment")).get("front_projection_cycles"))
    if series.get("version") != FRONT_VERSION or selected.get("view") != "front":
        return None
    event = next((e for e in _array(series.get("events", []), 1800)
                  if e.get("kind") == "front_bilateral_squat_cycle_candidate" and e.get("view") == "front"
                  and e.get("peak_frame_id") == selected["frame_id"] and e.get("peak") == selected["time"]
                  and type(e.get("track_id")) is int and e.get("track_id") == selected.get("track_id")), {})
    claimed = _dict(event.get("projection_boundaries"))
    if not claimed:
        return None
    compact = "projection_samples" in report
    rows = _array(report.get("projection_samples" if compact else "samples", []), 1801)
    stamps = {r.get("frame_id"): r for r in _array(report.get("samples", []), 1801)
              if type(r.get("frame_id")) is int} if compact else {}
    if compact and any(event.get(k + "_frame_id") not in stamps for k in ("start", "peak", "end")):
        return None
    observations = []
    previous_index = previous_frame = previous_time = None
    for index, row in enumerate(rows):
        frame, time = row.get("frame_id"), row.get("source_seconds")
        source_index = row.get("sample_index") if compact else index
        if (type(frame) is not int or frame < 0 or not _number(time, 0) or type(source_index) is not int
                or source_index < 0 or (previous_frame is not None and
                    (frame <= previous_frame or time <= previous_time or source_index <= previous_index))):
            return None
        if compact:
            if frame in stamps and any(stamps[frame].get(k) != row.get(k) for k in
                                       ("source_seconds", "track_id", "view", "reason")):
                return None
            native = _dict(row.get("native"))
            joints = native.get("joints")
            xy, flags = [None] * 17, [False] * 17
            if isinstance(joints, list) and len(joints) == 8:
                for j, point in zip((5, 6, 11, 12, 13, 14, 15, 16), joints):
                    if isinstance(point, list) and len(point) == 2 and all(_number(v, 0, 1) and 0 < v < 1 for v in point):
                        xy[j], flags[j] = point, True
            native = {"version": OBSERVATION_VERSION, "width": native.get("width"), "height": native.get("height"),
                      "track_id": native.get("track_id"), "kpts_xy": xy, "joint_eligibility": flags}
        else:
            native = _dict(row.get("squat_observation"))
        view, reason = row.get("view"), row.get("reason")
        measured_row = {"frame_id": frame, "source_seconds": time, "view": view, "body_side": None,
                        "track_id": row.get("track_id"), "reason": reason, "native_evidence": native, "values": {}}
        if native.get("version") != OBSERVATION_VERSION:
            measured_row["reason"] = "unavailable_native_observation"
        elif _geometry(measured_row) is not None:
            measured_row["values"] = measure_observation({**native, "feet": {}}, "front", None)["values"]
        if previous_index is not None and source_index != previous_index + 1:
            observations.append({**measured_row, "reason": "unobserved_interval", "view": None})
        observations.append(measured_row)
        previous_index, previous_frame, previous_time = source_index, frame, time
    recomputed = front_projection_cycles(observations, low_windows)["events"]
    core = ("track_id", "start", "peak", "end", "start_frame_id", "peak_frame_id", "end_frame_id")
    verified = next((e for e in recomputed if all(e[k] == event.get(k) for k in core)), {})
    bounds = _dict(verified.get("projection_boundaries"))
    start_only = any(s in question for s in boundary_terms["start"])
    end_only = any(s in question for s in boundary_terms["end"])
    keys = ["start"] if start_only and not end_only else ["end"] if end_only and not start_only else ["start", "end"]
    parts, evidence = [], []
    for key in keys:
        bound = bounds.get(key)
        if not bound or claimed.get(key) != bound:
            continue
        label = "下蹲前" if key == "start" else "起身后"
        parts.append(f"{label}的双腿投影高位在 {bound['first_seconds']:.2f}–{bound['last_seconds']:.2f} 秒")
        evidence.append({"frame_id": bound["frame_id"], "time": bound["source_seconds"],
                         "view": next(o["view"] for o in observations if o["frame_id"] == bound["frame_id"]),
                         "anchor_frame_id": event["peak_frame_id"], "label": label + "双腿高位参考"})
    if not parts:
        return None
    ordinal = _ordinal(question)
    selection = f"第 {ordinal} 次，" if ordinal is not None else ""
    answer = selection + "，".join(parts) + "。这段机位曾短暂待确认，参考区间来自同一人连续可见的双腿。"
    if start_only or end_only:
        answer += "画面只能定位这段高位，精确的动作起止仍待确认。"
    else:
        answer += f"在能确认正面的片段内，双腿投影下降 {event['peak']-event['start']:.2f} 秒，回升 {event['end']-event['peak']:.2f} 秒。"
    return _result("tempo", answer, "partial", evidence)


def _squat_answer(
    topic, report, question, frame, ordinal, rules, source_index, records
):
    if topic == "count":
        front = _front_count_evidence(report)
        if front:
            answer = f"正面画面记录到 {len(front)} 次双腿下蹲再回起。"
            side_count = report.get("candidate_cycles")
            if type(side_count) is int and side_count > 0:
                answer += f"侧面另外找到 {side_count} 次完整深蹲候选。"
            return _result(topic, answer + "这里只计动作起落都拍清的片段。", "partial", front[:3])
    if topic == "count" and type(report.get("candidate_cycles")) is int:
        result = _generic("bodyweight_squat", topic, report, None)
        for ev in result["evidence"]:
            for w in _array(
                _dict(report.get("squat_assessment")).get("low_windows", []), 1800
            ):
                side = w.get("body_side")
                chain = _dict(_dict(w.get("knee_chains")).get(side))
                if (
                    side in SIDES
                    and chain.get("peak") == ev["time"]
                    and type(w.get("anchor_frame_id")) is int
                ):
                    ev.update(
                        anchor_frame_id=w["anchor_frame_id"],
                        label=f"{SIDES[side]}腿计次转折",
                    )
                    if report["candidate_cycles"] == 1:
                        result["answer"] += (
                            f"本次{SIDES[side]}腿计次转折在 {ev['time']:.2f} 秒。"
                        )
                    break
        return result
    reps = records()
    selected = next((e for e in reps if e["frame_id"] == frame), None)
    if ordinal is not None:
        selected = reps[ordinal - 1] if 1 <= ordinal <= len(reps) else None
    if topic == "tempo" and (not reps or (ordinal is not None and "正面" in question)):
        frontal = _front_count_evidence(report)
        if ordinal is not None:
            anchor = frontal[ordinal-1] if 1 <= ordinal <= len(frontal) else None
        else:
            anchor = next((a for a in frontal if a["frame_id"] == frame), None)
            if frame is None and len(frontal) == 1:
                anchor = frontal[0]
        if anchor:
            row = next(r for r in report["samples"] if r.get("frame_id") == anchor["frame_id"])
            verified = _observed_projection_timing(report, {**anchor,"track_id":row.get("track_id")},
                                                   question, rules["tempo"]["boundary_terms"])
            if verified is not None:
                return verified
    if (frame is not None or ordinal is not None) and not selected:
        return _result(
            topic, "在这段记录里找不到所选的动作，请重新选择一次。", "unavailable"
        )
    if topic == "count":
        complete = sum(e["complete"] for e in reps)
        answer = f"当前复盘可定位 {len(reps)} 个低位，其中 {complete} 个有完整动作边界。"
        status = "answered" if reps else "unavailable"
        if complete < len(reps):
            status = "partial"
        if reps and complete == 0:
            answer = f"这段视频能看到 {len(reps)} 个低位。完整下蹲和起身的边界仍待确认，总次数暂时无法确定。"
        return _result(
            topic,
            answer,
            status,
            [_evidence(e, "低位", e["view"])[0] for e in reps[:3]],
        )
    if topic == "compare":
        return _compare(reps, selected, question)
    if topic == "overview" and not reps:
        return _generic("bodyweight_squat", topic, report, frame, ordinal)
    if not reps:
        return _result(
            topic, "还没有可定位的低位片段。先完成分析，再选择一次动作。", "unavailable"
        )
    if not selected:
        view = rules[topic].get("view")
        selected = next((e for e in reps if e["view"] == view), reps[0])
    available_views = {rep["view"] for rep in reps}
    if topic == "tempo":
        projected = _observed_projection_timing(report, selected, question, rules["tempo"]["boundary_terms"])
        if projected is not None:
            return projected
    if topic == "overview":
        keys = (
            ["depth", "tempo", "angle"]
            if selected["view"] == "side"
            else ["stance", "knees", "tempo", "heading"]
        )
        parts = [_squat_answer_at(k, selected, rules, source_index, available_views) for k in keys]
        parts = [p for p in parts if p["status"] != "unavailable"][:2]
        if parts:
            refs = {s["id"]: s for p in parts for s in p["sources"]}
            return _result(
                topic,
                " ".join(p["answer"] for p in parts),
                "partial"
                if any(p["status"] == "partial" for p in parts)
                else "answered",
                [e for p in parts for e in p["evidence"]],
                refs.values(),
            )
        return _result(
            topic,
            "可以回看所选低位。这个动作暂时没有足够的深度、站距或节奏读数。",
            "partial",
            _evidence(selected, "低位", selected["view"]),
        )
    return _squat_answer_at(topic, selected, rules, source_index, available_views)


def _squat_answer_at(topic, selected, rules, source_index, available_views):
    rule = rules[topic]
    if rule["view"] not in ("either", selected["view"]):
        required_view = VIEWS[rule["view"]]
        instruction = (f"请切换到{required_view}片段。" if rule["view"] in available_views
                       else f"这份复盘没有可用的{required_view}低位片段。下次{rule['capture']}")
        return _result(
            topic,
            f"当前这次动作是{VIEWS[selected['view']]}。{instruction}",
            "unavailable",
        )
    refs = [
        {
            "id": key,
            "title": source_index[key]["title"],
            "url": source_index[key]["url"],
        }
        for key in rule["sources"]
    ]
    return _topic_answer(topic, selected, rule, refs)
