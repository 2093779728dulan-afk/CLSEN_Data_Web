# ruff: noqa: RUF001 -- Chinese agent-facing field explanations.
"""Versioned reading notes for the existing MCP results, not business facts."""

from typing import Any

CONSUMPTION_VERSION = "clsen-sales-consumption-v3"
CONSUMPTION_CONTRACT: dict[str, Any] = {
    "schema_version": CONSUMPTION_VERSION,
    "facts_included": False,
    "scope": {
        "fields": [
            "site_id",
            "report_source_scope_id",
            "query",
            "selection",
            "access_context.store_id",
            "access_context.report_source_scope_id",
            "access_context.credential_store_ids",
            "access_context.credential_stores",
        ],
        "stores": (
            "store_id只选择凭证固定授权的店铺；省略时使用明示默认店铺。"
            "旧凭证不因账号新增权限扩权。逐次核权，不跨店混用预算、快照或分页，"
            "不自动跨店汇总。credential_store_ids不是SKU或日期白名单。"
            "credential_stores只列固定集合中当前仍有权店铺的名称、ID与来源，"
            "不把店铺名称当稳定ID或把固定集合当当前可用清单。"
        ),
        "rule": (
            "以本次返回的站点/来源范围、稳定ID和确切期间为准；"
            "不要扩成全公司或全部渠道。"
        ),
        "dates": (
            "报告日期为站点日历日期，from/to含首尾；"
            "时区从同站点availability/report的reporting_timezone读取。"
            "源事件时间戳保留原时区偏移，不混作报表日期。"
        ),
        "as_of": (
            "统计截止日，不是可重放的历史业务快照；latest_*_report_date是"
            "资料最新日，不是本次区间结束日。"
        ),
        "consistent_as_of": (
            "provenance.consistent_as_of是本次数据库一致性读取时刻；"
            "不是查询业务日期、原备份日期或最新报表日。"
        ),
        "fact_cutoff_at": (
            "provenance.fact_cutoff_at在fact_basis=current时等于本次一致性"
            "读取时刻；catalog_snapshot时是所选发布快照的事实截止时刻。"
            "两者都不改变from/to范围，也不证明资料已同步至该时刻。"
        ),
    },
    "metrics": {
        "source_keys": {
            "business_report.units_ordered": "units",
            "return_report.quantity": "returns",
            "return_report.reason": "return_reasons[].code",
        },
        "units": "整数件数或null；不是独立订单数、人数或金额。",
        "returns": (
            "有效去重退货件数，按return_basis=event_date/report_date归属"
            "；不等于实物回库或同批订单最终退货。"
        ),
        "ratios": (
            "数值或精确小数字符串，按字段定义保留精度；源百分数已除100，"
            "不再次除100。读取numerator/denominator，不能跨日直接平均。"
        ),
        "reasons": (
            "原始code与中文label分开；null、空串和未知代码不合并。"
            "quantity是件数，不能数行；界面其他只是展示分组。"
        ),
        "return_sales_ratio": (
            "include_return_sales_ratio=true：根/实体/排行item的本期全部原因returns/units。"
            "value为六位小数字符串，可>1，非最终退货率；保留is_partial。"
            "null_reason=quantity_missing为数量未知，zero_sales为零销量，均非0%。"
            "同范围/来源汇总用总分子/总分母，不平均比例。"
        ),
    },
    "quality": {
        "value_states": {
            "observed": "有已观察数值，仍须检查is_partial。",
            "zero": "当前观测范围的真零；不证明整期资料齐全。",
            "missing_report": "缺报或没有可观察资料；结合null_reason和覆盖日期解释。",
            "undefined_denominator": "比例分母不可用，结果不可计算。",
            "identity_unmapped": "报告中的销售来源身份未映射；不是该SKU卖出或退货0件。",
        },
        "null_value": (
            "数值null表示未知或不可计算，读取value_state/null_reason；不是0。"
        ),
        "partial": (
            "is_partial=true或source_completeness=partial/indeterminate时"
            "保留限制；observed_days与expected_days相等也不证明身份全部映"
            "射或事件结果已最终确定。"
        ),
        "identity": (
            "销售来源未映射、知识库身份未确认是不同关系；"
            "销售style_id/sku_id不能替代知识库parent_sku/seller_sku。"
        ),
    },
    "completeness": {
        "pagination": (
            "has_more=true时尚未读完，固定条件/页大小并携带本工具expected"
            "_snapshot续页；false只表示本次分页结束。"
        ),
        "objects": (
            "selected_entity_count是所选对象数，"
            "returned_entity_count/len(entities)是本次返回数；"
            "entity_scope=ranking_members不是全量。"
        ),
        "ranking": (
            "total_items是参评对象数，excluded_count未参与；"
            "quantity按ranking_by指全部退货或单个原因，不能混加。"
        ),
        "aggregation": (
            "summary、trend、breakdown和排行是同一事实的不同视角，"
            "不重复累计；reason.share_of_observed_returns的分母是已观察退"
            "货，不是订单销量。"
        ),
    },
    "evidence": {
        "source_reference": (
            "同条件父报告的来源引用，传expected_source核对；不授予权限。"
        ),
        "snapshot": (
            "当前身份/范围/版本/选择的读取引用，原样回传；"
            "不同工具、选择或原因不能互换。"
        ),
        "provenance": (
            "保留目录、发布、去重等版本；知识库版本另行核对，不声称跨服务同一原子快照。"
        ),
    },
    "read_budget": {
        "start": (
            "一次任务先summary+start_read_budget=true，"
            "从结果read_budget.reference取引用，所有续读带read_budget_reference。"
        ),
        "limits": (
            "账号/角色/站点绑定，5分钟12次尝试、累计事实256KiB/单次128KiB，"
            "含结构化与文本，不含预算说明/外壳，不是Token；旧调用无任务累计限制。"
        ),
        "stop": (
            "耗尽/过期说明未读范围，不自动重开引用绕过；两个项目分别受各自来源控制。"
        ),
        "breakdown_pages": (
            "breakdown_page及breakdown_page_size按周期分组分页，sku_id"
            "entities仅本页；固定范围/页大小并带snapshot，原上游1MiB限制仍在。"
        ),
    },
    "result_paths": {
        "return_comments": (
            "read_sales_return_comments默认summary只给覆盖计数，正文沿原特权角色。"
            "预览items是样本；has_more与budget_exhausted、text_truncated分别解释。"
            "summary的read_reference和snapshot续读，最多3次预览/5次正文；"
            "模式遮蔽不保证移除全部个人信息，额度/权限/来源失败按next_action停止。"
        ),
        "report_brief": (
            "periods[].values/quality/coverage；用current_period_id选择本期。"
        ),
        "report": (
            "periods[].facts.values/quality及coverage；period_id唯一，"
            "rankings只引用entity_id。"
        ),
        "analysis_summary": (
            "summary.values/quality/return_reasons；selection与coverage给本次范围。"
        ),
        "analysis_trend": "periods[].values/quality；每周期一项。",
        "analysis_breakdown": (
            "periods[].groups[].values/quality与sku_ids；"
            "sku_identities给明确颜色/尺码。按尺码跨颜色合计，"
            "指定色码须选真实sku_id。"
        ),
        "ranking": (
            "items[].quantity/total_returns/is_partial/return_reasons；"
            "window取自同条件父报告，as_of沿用父报告。"
        ),
        "source_fields": (
            "observations及page/has_more/next_page；仅按需追溯，敏感字段不开放。"
        ),
        "availability": (
            "source_availability、days和readiness给可读日期、覆盖及前置状"
            "态；不是数量事实。"
        ),
        "identity_links": (
            "items[].state/confirmation/knowledge_current_revision_verifi"
            "ed及双方版本须核对；未确认时只做销售来源的独立分析。"
        ),
    },
    "answer_rules": [
        "回答必要的范围、口径、关键质量限制与来源引用；不必复述整个JSON。",
        "区分已确认事实、资料不足和待验证假设；未读完或错误时说明未完成范围。",
        "退货原因是报表记载的理由，不单凭代码认定材料缺陷、尺码根因或责任。",
        "没有订单归属关联就不报同批订单最终退货率；库存/广告归因/金额及未读知识库信息不能凭销售日报补全。",
        (
            "没有订单批次及退货终态证据时，只能说无法确认退货是否最终结束；"
            "不能断言未来一定还有退货或已经全部结束。"
        ),
        "错误按next_action处理；认证失败停止该来源依赖查询，不改参数或换账号绕过。",
    ],
}
