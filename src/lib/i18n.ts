/**
 * Arayüz dili — kabuk, aksiyon ve bağlantı ekranı metinleri.
 *
 * Kapsam bilerek sınırlıdır. Eksik anahtar her zaman Türkçe metne düşer,
 * böylece yarım çeviri yüzünden boş etiket görünmez.
 */

export const LOCALES = ["tr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "tr";
export const LOCALE_COOKIE = "abys_lang";
export const LOCALE_STORAGE_KEY = "abys.locale";
export const LOCALE_EVENT = "abys-locale-change";

export type ShellKey =
  | "nav.dashboard"
  | "nav.operations"
  | "nav.organization"
  | "nav.decisionLedger"
  | "nav.forecast"
  | "nav.process"
  | "nav.options"
  | "nav.kpi"
  | "nav.dataQuality"
  | "nav.ask"
  | "nav.decisions"
  | "nav.actions"
  | "nav.scenarios"
  | "nav.memory"
  | "nav.analysis"
  | "nav.reports"
  | "nav.alerts"
  | "nav.erpData"
  | "nav.profit"
  | "profit.syncFailing"
  | "profit.reconciled"
  | "profit.mismatch"
  | "profit.mismatch.line"
  | "profit.lastSync"
  | "profit.vatNote"
  | "profit.daily"
  | "profit.daily.hint"
  | "profit.daily.point"
  | "profit.table"
  | "profit.categories"
  | "profit.noCategory"
  | "profit.col.date"
  | "profit.col.category"
  | "profit.col.revenue"
  | "profit.col.share"
  | "profit.col.profit"
  | "profit.col.margin"
  | "profit.col.change"
  | "profit.home.attention"
  | "profit.revenueTitle"
  | "profit.col.product"
  | "profit.col.status"
  | "profit.col.why"
  | "profit.col.advice"
  | "profit.col.impact"
  | "profit.col.units"
  | "profit.why.below_cost"
  | "profit.why.margin_squeeze"
  | "profit.why.stockout"
  | "profit.why.outOfStock"
  | "profit.why.decline"
  | "profit.why.dead_stock"
  | "profit.advice.minPrice"
  | "profit.advice.price"
  | "profit.advice.order"
  | "profit.advice.clear"
  | "profit.follow.hint"
  | "profit.showAll"
  | "profit.subtitle"
  | "profit.home.title"
  | "profit.home.open"
  | "profit.home.clear"
  | "profit.loading"
  | "profit.failed"
  | "profit.retry"
  | "profit.noData"
  | "profit.noClosedDay"
  | "profit.noProducts"
  | "profit.noStock"
  | "profit.stale"
  | "profit.coverage"
  | "profit.period.day"
  | "profit.period.week"
  | "profit.period.month"
  | "profit.period.today"
  | "profit.vs.day"
  | "profit.vs.period"
  | "profit.revenue"
  | "profit.gross"
  | "profit.kind.below_cost"
  | "profit.confidence.medium"
  | "profit.confidence.low"
  | "profit.doubt.stock_record"
  | "profit.doubt.few_sales"
  | "profit.doubt.partial_cost"
  | "profit.doubt.short_history"
  | "profit.doubt.old_data"
  | "profit.kind.margin_squeeze"
  | "profit.kind.stockout"
  | "profit.kind.decline"
  | "profit.kind.dead_stock"
  | "profit.total.below_cost"
  | "profit.total.margin_squeeze"
  | "profit.total.stockout"
  | "profit.total.decline"
  | "profit.total.dead_stock"
  | "profit.empty"
  | "profit.shown"
  | "profit.suspect"
  | "profit.cause.out_of_stock"
  | "profit.cause.price_up"
  | "profit.follow"
  | "profit.following"
  | "profit.followFailed"
  | "profit.csv"
  | "profit.copy"
  | "profit.copied"
  | "profit.copyFailed"
  | "profit.top"
  | "profit.top.line"
  | "profit.follow.title"
  | "profit.follow.intro"
  | "profit.follow.empty"
  | "profit.follow.waiting"
  | "profit.follow.unmeasurable"
  | "profit.follow.gain"
  | "profit.follow.released"
  | "profit.follow.price"
  | "profit.follow.resolved"
  | "profit.follow.close"
  | "profit.follow.closed"
  | "profit.follow.sum"
  | "profit.follow.started"
  | "api.businessPulse.findingGone"
  | "api.businessPulse.followupMissing"
  | "audit.type.insight_followup_created"
  | "audit.type.insight_followup_closed"
  | "priorities.kind.business_finding"
  | "priorities.sum.findings"
  | "priorities.rule.findings"
  | "priorities.factor.finding_below_cost"
  | "priorities.factor.finding_stockout"
  | "priorities.factor.finding_margin_squeeze"
  | "priorities.factor.finding_decline"
  | "priorities.factor.finding_dead_stock"
  | "priorities.factor.finding_impact"
  | "priorities.infoSignals"
  | "risk.emptyInfo"
  | "ask.example.topProducts"
  | "ask.example.lastMonth"
  | "ask.example.losing"
  | "ask.example.runningOut"
  | "nav.group.decide"
  | "nav.group.monitor"
  | "nav.group.data"
  | "nav.group.admin"
  | "nav.quick"
  | "erpData.from"
  | "erpData.to"
  | "erpData.apply"
  | "erpData.exporting"
  | "erpData.productName"
  | "api.sourceRecords.tooMany"
  | "audit.type.source_records_exported"
  | "audit.type.sales_report_exported"
  | "api.salesReport.invalidParams"
  | "api.salesReport.liveUnavailable"
  | "api.salesReport.liveTooSoon"
  | "api.salesReport.liveFailed"
  | "salesReport.title"
  | "salesReport.range"
  | "salesReport.from"
  | "salesReport.to"
  | "salesReport.group"
  | "salesReport.group.day"
  | "salesReport.group.week"
  | "salesReport.group.month"
  | "salesReport.preset.week"
  | "salesReport.preset.month"
  | "salesReport.preset.lastMonth"
  | "salesReport.preset.quarter"
  | "salesReport.period"
  | "salesReport.gross"
  | "salesReport.returns"
  | "salesReport.net"
  | "salesReport.cost"
  | "salesReport.costCoverage"
  | "salesReport.grossProfit"
  | "salesReport.margin"
  | "salesReport.netProfit"
  | "salesReport.netProfitMissing"
  | "salesReport.receipts"
  | "salesReport.previous"
  | "salesReport.change"
  | "salesReport.vsPrevious"
  | "salesReport.vsPreviousClosed"
  | "salesReport.unknown"
  | "salesReport.noSplit"
  | "salesReport.coverage"
  | "salesReport.emptyDays"
  | "salesReport.daysWithoutSales"
  | "salesReport.reconciliation"
  | "salesReport.reconciled"
  | "salesReport.loading"
  | "salesReport.failed"
  | "salesReport.showAll"
  | "salesReport.excel"
  | "salesReport.compare"
  | "salesReport.comparing"
  | "salesReport.live.same"
  | "salesReport.live.different"
  | "salesReport.live.detail"
  | "salesReport.live.withoutProduct"
  | "salesReport.sheet.summary"
  | "salesReport.sheet.periods"
  | "salesReport.sheet.categories"
  | "salesReport.sheet.products"
  | "audit.type.erp12_source_verified"
  | "erpData.subtitle"
  | "erpData.source"
  | "erpData.type"
  | "erpData.search"
  | "erpData.searchPlaceholder"
  | "erpData.loading"
  | "erpData.failed"
  | "erpData.empty"
  | "erpData.noMatch"
  | "erpData.count"
  | "erpData.lastSync"
  | "erpData.id"
  | "erpData.updated"
  | "erpData.received"
  | "erpData.prev"
  | "erpData.next"
  | "erpData.page"
  | "erpData.csv"
  | "erpData.entity.product"
  | "erpData.entity.inventory"
  | "erpData.entity.order_line"
  | "erpData.entity.order"
  | "erpData.entity.measurement"
  | "erpData.entity.customer"
  | "erpData.entity.supplier"
  | "erpData.entity.invoice"
  | "erpData.entity.payment"
  | "erpData.entity.cash_movement"
  | "erpData.entity.price_history"
  | "erpData.field.name"
  | "erpData.field.sku"
  | "erpData.field.productId"
  | "erpData.field.category"
  | "erpData.field.order_date"
  | "erpData.field.observed_at"
  | "erpData.field.quantity"
  | "erpData.field.unit_cost"
  | "erpData.field.line_amount"
  | "erpData.field.currency"
  | "erpData.field.net_sales"
  | "erpData.field.gross_sales"
  | "erpData.field.returns_total"
  | "erpData.field.cogs"
  | "erpData.field.units_sold"
  | "erpData.field.returned_units"
  | "erpData.field.transactions"
  | "erpData.field.metric"
  | "erpData.field.value"
  | "erpData.field.price"
  | "erpData.field.customerId"
  | "erpData.field.email"
  | "api.sourceRecords.invalidParams"
  | "api.sourceRecords.unknownSource"
  | "risk.nav"
  | "risk.subtitle"
  | "risk.loading"
  | "risk.error"
  | "risk.forbidden"
  | "risk.emptyTitle"
  | "risk.emptyBody"
  | "risk.emptyUpload"
  | "risk.areas"
  | "risk.areaKpis"
  | "risk.ranked"
  | "risk.shownOf"
  | "risk.score"
  | "risk.confidence"
  | "risk.daysToBreach"
  | "risk.horizon"
  | "risk.interval"
  | "risk.backtest"
  | "risk.kind.threshold"
  | "risk.kind.trend"
  | "risk.kind.anomaly"
  | "risk.kind.forecast_breach"
  | "risk.kind.kpi_anomaly"
  | "risk.expand"
  | "risk.collapse"
  | "risk.signals"
  | "risk.evidence"
  | "risk.openSignals"
  | "risk.openCase"
  | "risk.dataset"
  | "risk.observation"
  | "risk.noCase"
  | "risk.limits"
  | "risk.limit.ordering"
  | "risk.limit.causal"
  | "risk.explanation"
  | "risk.explanationSingle"
  | "risk.area.general"
  | "risk.engine"
  | "risk.topItems"
  | "risk.viewAll"
  | "risk.emptyShort"
  | "nav.integrations"
  | "nav.connectors"
  | "nav.externalSources"
  | "dash.external.title"
  | "dash.external.empty"
  | "dash.external.open"
  | "dash.external.disclaimer"
  | "nav.discovery"
  | "nav.advisors"
  | "nav.audit"
  | "nav.settings"
  | "shell.session"
  | "shell.logout"
  | "shell.language"
  | "shell.darkTheme"
  | "shell.navigation"
  | "shell.user"
  | "login.title"
  | "login.accent"
  | "login.subtitle"
  | "login.email"
  | "login.password"
  | "login.submit"
  | "login.submitting"
  | "login.forgot"
  | "login.sso"
  | "login.showPassword"
  | "login.hidePassword"
  | "login.brandKicker"
  | "login.brandHeadline"
  | "login.brandBody"
  | "login.point1"
  | "login.point2"
  | "login.point3"
  | "login.formKicker"
  | "login.secureSession"
  | "login.error.invalid"
  | "login.error.emailRequired"
  | "login.error.tooMany"
  | "login.error.network"
  | "login.error.server"
  | "login.error.ssoNotConfigured"
  | "login.error.ssoState"
  | "login.error.ssoProvider"
  | "login.error.ssoCode"
  | "login.error.ssoDiscovery"
  | "login.error.ssoExchange"
  | "login.error.ssoVerify"
  | "login.error.ssoUnknownUser"
  | "api.auth.sessionRequired"
  | "decisions.mineFilter"
  | "decisions.mineEmpty"
  | "decisions.ownerMe"
  | "decisions.ownerName"
  | "decisions.ownerDecideBy"
  | "priorities.kind.action_blocked"
  | "priorities.factor.action_blocked"
  | "priorities.factor.blocked_days"
  | "priorities.rule.blocked"
  | "api.err.actionNotFound"
  | "api.err.blockerActionNotActive"
  | "api.err.blockerAlreadyOpen"
  | "api.err.blockerNotOpen"
  | "blocker.raise"
  | "blocker.reason"
  | "blocker.needs"
  | "blocker.submit"
  | "blocker.cancel"
  | "blocker.saving"
  | "blocker.blocked"
  | "blocker.reasonLabel"
  | "blocker.needsLabel"
  | "blocker.raisedBy"
  | "blocker.resolution"
  | "blocker.resolve"
  | "blocker.filter"
  | "blocker.failed"
  | "blocker.network"
  | "priorities.scaled"
  | "api.err.caseNotFound"
  | "api.err.caseNotOpen"
  | "api.err.invalidAssignee"
  | "api.err.decideByNeedsAssignee"
  | "api.err.decideByInvalid"
  | "api.err.decideByPast"
  | "api.err.decideByTooFar"
  | "assignment.title"
  | "assignment.loading"
  | "assignment.owner"
  | "assignment.you"
  | "assignment.decideBy"
  | "assignment.assignedBy"
  | "assignment.none"
  | "assignment.closed"
  | "assignment.assignee"
  | "assignment.nobody"
  | "assignment.deadline"
  | "assignment.save"
  | "assignment.saving"
  | "assignment.saved"
  | "assignment.cleared"
  | "assignment.unchanged"
  | "assignment.readOnly"
  | "assignment.failed"
  | "assignment.network"
  | "priorities.factor.assigned_to_you"
  | "priorities.factor.decide_by_overdue"
  | "priorities.factor.decide_by_soon"
  | "priorities.rule.ownership"
  | "nav.priorities"
  | "priorities.subtitle"
  | "priorities.method"
  | "priorities.loading"
  | "priorities.error.unauthorized"
  | "priorities.error.forbidden"
  | "priorities.error.failed"
  | "priorities.summary"
  | "priorities.sum.actions"
  | "priorities.sum.cases"
  | "priorities.sum.signals"
  | "priorities.sum.reviews"
  | "priorities.sum.approvals"
  | "priorities.empty"
  | "priorities.why"
  | "priorities.due"
  | "priorities.owner"
  | "priorities.open"
  | "priorities.scoreLabel"
  | "priorities.truncated"
  | "priorities.howTitle"
  | "priorities.generatedAt"
  | "priorities.kind.action_overdue"
  | "priorities.kind.action_due_soon"
  | "priorities.kind.decision_case"
  | "priorities.kind.signal"
  | "priorities.kind.review_overdue"
  | "priorities.kind.review_due_soon"
  | "priorities.kind.execution_approval"
  | "priorities.kind.kpi_approval"
  | "priorities.factor.life_safety"
  | "priorities.factor.case_critical"
  | "priorities.factor.case_warning"
  | "priorities.factor.case_info"
  | "priorities.factor.signal_critical"
  | "priorities.factor.signal_warning"
  | "priorities.factor.action_overdue"
  | "priorities.factor.action_overdue_days"
  | "priorities.factor.action_due_soon"
  | "priorities.factor.review_overdue"
  | "priorities.factor.review_overdue_days"
  | "priorities.factor.review_due_soon"
  | "priorities.factor.approval_execution"
  | "priorities.factor.approval_kpi"
  | "priorities.factor.waiting_days"
  | "priorities.factor.age_days"
  | "priorities.factor.confidence"
  | "priorities.rule.actions"
  | "priorities.rule.cases"
  | "priorities.rule.signals"
  | "priorities.rule.reviews"
  | "priorities.rule.approvals"
  | "priorities.rule.cap"
  | "api.err.decisionNotFound"
  | "api.err.reviewDateInvalid"
  | "api.err.reviewDatePast"
  | "api.err.reviewDateTooFar"
  | "reviews.title"
  | "reviews.subtitle"
  | "reviews.loading"
  | "reviews.loadFailed"
  | "reviews.empty"
  | "reviews.overdue"
  | "reviews.dueSoon"
  | "reviews.upcoming"
  | "reviews.dueOn"
  | "reviews.daysOverdue"
  | "reviews.dueToday"
  | "reviews.daysLeft"
  | "reviews.scheduledBy"
  | "reviews.recordOutcome"
  | "reviews.reschedule"
  | "reviews.clear"
  | "reviews.save"
  | "reviews.cancel"
  | "reviews.saving"
  | "reviews.scheduleTitle"
  | "reviews.decision"
  | "reviews.date"
  | "reviews.schedule"
  | "reviews.noCandidates"
  | "reviews.pickDecision"
  | "reviews.saved"
  | "reviews.cleared"
  | "reviews.unchanged"
  | "reviews.readOnly"
  | "reviews.failed"
  | "reviews.network"
  | "kpi.govFourEyesOwnRevision"
  | "settings.governance.title"
  | "settings.governance.subtitle"
  | "settings.governance.execution"
  | "settings.governance.kpi"
  | "settings.governance.on"
  | "settings.governance.off"
  | "settings.governance.save"
  | "settings.governance.saving"
  | "settings.governance.saved"
  | "settings.governance.unchanged"
  | "settings.governance.loading"
  | "settings.governance.readOnly"
  | "settings.governance.lastChanged"
  | "settings.governance.neverChanged"
  | "settings.governance.approverHint"
  | "settings.governance.failed"
  | "settings.governance.network"
  | "actions.fourEyesActive"
  | "actions.fourEyesOwn"
  | "api.err.bitrixSyncFailed"
  | "api.err.connectorRunFailed"
  | "api.err.signalUpdateFailed"
  | "api.err.signalNoteFailed"
  | "api.err.externalContextLinkFailed"
  | "api.err.externalContextIngestFailed"
  | "api.err.externalContextReviewFailed"
  | "api.err.kpiValidationFailed"
  | "api.err.kpiApprovalFailed"
  | "api.err.reportSaveFailed"
  | "api.err.streamPollFailed"
  | "api.err.actionUpdateFailed"
  | "api.err.executionIntentFailed"
  | "api.err.outcomeMeasureFailed"
  | "api.err.aiProviderFailed"
  | "api.err.businessProfileFailed"
  | "api.err.survivorshipFailed"
  | "api.err.identityConflictFailed"
  | "api.err.decisionFailed"
  | "api.err.caseSignalFailed"
  | "api.err.mappingConflict"
  | "api.err.syncBusy"
  | "api.err.solutionCaseFailed"
  | "api.err.requestTimeout15"
  | "api.err.requestFailed"
  | "api.err.queryTimeout10"
  | "api.err.queryFailed"
  | "api.err.headerPathPlaceholder"
  | "api.err.requestBodyTooLarge"
  | "api.err.invalidRequestBody"
  | "api.err.bodyPathPlaceholder"
  | "api.err.syncStartFailed"
  | "api.err.syncFailed"
  | "api.err.fileParseFailed"
  | "api.err.importStartFailed"
  | "api.err.importFailed"
  | "api.err.optimizationInputInvalid"
  | "api.err.unknown"
  | "api.err.textExtractFailed"
  | "api.err.scenarioCompareInvalid"
  | "api.rate.anonymous"
  | "api.rate.apiKey"
  | "api.rate.org"
  | "api.rate.login"
  | "api.rate.password"
  | "api.rate.ai"
  | "api.err.invalidLimit"
  | "api.err.bootstrapUnavailable"
  | "api.err.bootstrapRateLimited"
  | "api.err.bootstrapClosed"
  | "api.err.bootstrapUnverified"
  | "api.err.migrationApprovalPending"
  | "api.err.bootstrapAlreadyClosed"
  | "api.err.emailAlreadyRegistered"
  | "api.err.bootstrapFailed"
  | "api.err.connectorNotFileImport"
  | "api.err.file5mbLimit"
  | "api.err.multipartExpected"
  | "api.err.fileFieldExpected"
  | "api.err.fileEmpty"
  | "api.err.fileNoRows"
  | "api.err.fileConnectorNotSchedulable"
  | "api.err.fileConnectorUsesImport"
  | "api.err.sqlAdhocDisabled"
  | "api.err.sqlSecretMissing"
  | "api.err.sqlPlainConnectionString"
  | "api.err.sqlTargetRejected"
  | "api.err.payloadTooLarge"
  | "api.err.identityConflictActionRequired"
  | "api.err.file2mbLimit"
  | "api.err.duplicateHeaderColumn"
  | "api.err.maxUploadRows"
  | "api.err.mappingJsonInvalid"
  | "api.err.mappingFormatInvalid"
  | "api.err.columnsNotAutoMapped"
  | "api.err.maxKpiPoints"
  | "api.err.fileHasInvalidRows"
  | "api.err.observationNotAccepted"
  | "api.err.invalidInput"
  | "api.err.reviewDecisionInvalid"
  | "api.err.observationNotFound"
  | "api.err.reviewStatusInvalid"
  | "api.err.bodyTooLarge"
  | "api.err.invalidJson"
  | "api.err.exposureInvalid"
  | "api.err.unknownSectorId"
  | "api.err.configInvalid"
  | "api.err.forecastMinPoints"
  | "api.err.fxParamsRequired"
  | "api.err.fxProvidersDisabled"
  | "api.err.fxRangeInvalid"
  | "api.err.invalidSource"
  | "api.err.bitrixOrgUnbound"
  | "api.err.bitrixTokenNotAuthorized"
  | "api.err.definitionNotFound"
  | "api.err.decisionIdRequired"
  | "api.err.outcomeConflictsVerified"
  | "api.err.reportNotFound"
  | "api.err.scenarioMissingValues"
  | "api.err.mustBeNumeric"
  | "api.err.scenarioInvalidValues"
  | "api.err.sectorNotFound"
  | "api.err.invalidNace"
  | "api.err.unknownPriority"
  | "api.err.solutionRunNotFound"
  | "api.err.solutionToolNotFound"
  | "api.err.multipartUnreadable"
  | "api.err.toolSourceRequired"
  | "api.err.toolConnectedUnsupported"
  | "api.err.toolConnectedNoRecords"
  | "api.err.noDataRows"
  | "api.err.maxProcessedRows"
  | "api.err.signalNotFound"
  | "api.err.signalOwnerSlaTogether"
  | "api.err.signalOwnerInvalid"
  | "api.err.signalSlaInvalid"
  | "api.err.signalOwnerSlaClearTogether"
  | "api.err.signalStatusInvalid"
  | "api.err.webhookEncryptionMissing"
  | "api.err.webhookEncryptionMissingOperator"
  | "api.err.deliveryInProgress"
  | "api.auth.currentPasswordInvalid"
  | "api.auth.passwordSame"
  | "api.auth.userNotFound"
  | "api.auth.sessionNotFound"
  | "api.auth.tooManyPasswordAttempts"
  | "pwChange.required"
  | "pwChange.knownPassword"
  | "pwChange.title"
  | "pwChange.body"
  | "pwChange.continue"
  | "pwChange.logout"
  | "mfa.codeRequired"
  | "mfa.codeInvalid"
  | "mfa.unavailable"
  | "mfa.alreadyEnabled"
  | "mfa.failed"
  | "mfa.title"
  | "mfa.help"
  | "mfa.on"
  | "mfa.off"
  | "mfa.enable"
  | "mfa.disable"
  | "mfa.confirm"
  | "mfa.code"
  | "mfa.setupBody"
  | "mfa.openApp"
  | "mfa.recoveryTitle"
  | "mfa.recoveryBody"
  | "mfa.recoverySaved"
  | "mfa.loginHint"
  | "mfa.requiredTitle"
  | "mfa.requiredBody"
  | "mfa.reset"
  | "mfa.resetConfirm"
  | "mfa.resetDone"
  | "api.actions.invalidId"
  | "api.actions.invalidStatus"
  | "api.outcomes.invalidDecisionId"
  | "api.outcomes.invalidLimit"
  | "api.outcomes.limitRange"
  | "api.outcomes.decisionNotFound"
  | "api.decisions.alreadyDecided"
  | "api.decisions.caseNotDecidable"
  | "api.users.emailExists"
  | "api.users.lastAdminProtected"
  | "api.scenarios.invalidSector"
  | "api.scenarios.invalidBody"
  | "api.scenarios.templateNotFound"
  | "api.common.invalidLabel"
  | "api.quality.limitInteger"
  | "api.quality.limitRange"
  | "api.quality.quarantineNotFound"
  | "api.quality.maxAgeInteger"
  | "api.quality.maxAgeRange"
  | "api.forecast.failed"
  | "api.forecast.noTimestamp"
  | "api.connectors.notFound"
  | "api.connectors.disabled"
  | "api.connectors.adapterNotFound"
  | "api.connectors.testUnsupported"
  | "api.connectors.unknown"
  | "api.connectors.unsupportedMethod"
  | "api.connectors.invalidUrl"
  | "api.connectors.schemeNotAllowed"
  | "api.connectors.ssrfBlocked"
  | "api.connectors.remoteError"
  | "api.connectors.emptyResponse"
  | "api.connectors.invalidConfig"
  | "api.connectors.wsdl.rate_limited"
  | "api.connectors.wsdl.invalid_request"
  | "api.connectors.wsdl.invalid_url"
  | "api.connectors.wsdl.host_not_allowed"
  | "api.connectors.wsdl.fetch_failed"
  | "api.connectors.wsdl.redirect_rejected"
  | "api.connectors.wsdl.invalid_content_type"
  | "api.connectors.wsdl.too_large"
  | "api.connectors.wsdl.invalid_xml"
  | "api.connectors.wsdl.not_wsdl11"
  | "api.connectors.wsdl.unsupported_construct"
  | "api.connectors.wsdl.endpoint_rejected"
  | "api.connectors.wsdl.ambiguous_endpoint"
  | "api.connectors.wsdl.selection_not_found"
  | "api.connectors.wsdl.no_compatible_operation"
  | "api.connectors.wsdl.duplicate_definition"
  | "api.connectors.wsdl.invalid_definition"
  | "api.connectors.invalidMapping"
  | "api.connectors.mappingUnchanged"
  | "api.connectors.configChanged"
  | "api.connectors.runNotOwned"
  | "api.connectors.notImplemented"
  | "api.connectors.invalidConnectionString"
  | "api.connectors.postgresOnly"
  | "api.connectors.connectFailed"
  | "api.connectors.emptyResult"
  | "api.connectors.querySingle"
  | "api.connectors.querySelectOnly"
  | "api.connectors.queryForbidden"
  | "api.ingest.fileTooLarge"
  | "api.ingest.invalidForm"
  | "api.ingest.fileRequired"
  | "api.ingest.emptyFile"
  | "api.ingest.emptyText"
  | "api.ingest.textTooLong"
  | "api.kpi.labelTooLong"
  | "api.kpi.notFound"
  | "api.integration.invalidKey"
  | "api.integration.missingScope"
  | "api.integration.bodyTooLarge"
  | "api.integration.invalidJson"
  | "api.integration.emptyEvents"
  | "api.integration.batchLimit"
  | "api.integration.keyNameRequired"
  | "api.integration.invalidScope"
  | "api.integration.keyIdRequired"
  | "api.integration.keyNotFound"
  | "api.integration.keyWarning"
  | "api.cases.caseIdRequired"
  | "api.cases.notFound"
  | "api.causal.linkNotFound"
  | "api.graph.rootRequired"
  | "api.graph.invalidDirection"
  | "api.graph.nodeNotFound"
  | "api.graph.ambiguousRoot"
  | "api.bitrix.orgIdRequired"
  | "api.bitrix.payloadTooLarge"
  | "api.bitrix.invalidBody"
  | "api.bitrix.invalidToken"
  | "api.bitrix.orgNotFound"
  | "api.analyze.invalidRole"
  | "api.analyze.scenarioRequired"
  | "api.analyze.scenarioTooLong"
  | "api.documents.fileTooLarge"
  | "api.documents.invalidForm"
  | "api.documents.fileRequired"
  | "api.documents.invalidTitle"
  | "api.risk.invalidBody"
  | "api.risk.dataEmpty"
  | "api.risk.dataTooLong"
  | "api.common.invalidBody"
  | "api.common.sectorIdRequired"
  | "api.actions.invalidIntentId"
  | "api.actions.preparationNotFound"
  | "api.ask.questionRequired"
  | "api.briefing.missingProfile"
  | "api.canonical.invalidId"
  | "api.canonical.notFound"
  | "api.canonical.invalidType"
  | "api.connectors.invalidSchedulerId"
  | "api.cases.dataRequired"
  | "api.cases.dataTooLong"
  | "api.cases.constraintsString"
  | "api.cases.memoryString"
  | "api.cases.sectorString"
  | "api.demo.productionDisabled"
  | "api.twin.invalidAsOf"
  | "api.forecast.labelTooLong"
  | "api.forecast.invalidScope"
  | "api.costPressure.invalidParams"
  | "api.costPressure.unknownSource"
  | "api.kpiMerge.invalid"
  | "api.kpiMerge.tooFewSources"
  | "api.kpiMerge.unknownConfig"
  | "api.kpiMerge.notFound"
  | "api.integration.authorizationRequired"
  | "api.integration.advisorRequired"
  | "api.webhook.invalidJson"
  | "api.webhook.emptyPayload"
  | "actions.title"
  | "actions.exportCsv"
  | "actions.subtitle"
  | "actions.empty"
  | "actions.loading"
  | "actions.unauthorized"
  | "actions.forbidden"
  | "actions.notFound"
  | "actions.loadFailed"
  | "actions.updateFailed"
  | "actions.overdueBadge"
  | "actions.days"
  | "actions.owner"
  | "actions.due"
  | "actions.notSpecified"
  | "actions.originDecision"
  | "actions.decisionState"
  | "actions.executionEvents"
  | "actions.lastEvent"
  | "actions.relatedRisk"
  | "actions.noRiskReference"
  | "actions.progressNote"
  | "actions.startProgress"
  | "actions.markDone"
  | "actions.cancel"
  | "actions.saveNote"
  | "actions.closeOutcome"
  | "actions.saveOutcome"
  | "actions.addAnotherOutcome"
  | "actions.latestOutcomeHeading"
  | "actions.latestOutcomeMeta"
  | "actions.outcomeHistory"
  | "actions.hideOutcomeHistory"
  | "actions.outcomeHistoryHint"
  | "actions.outcomeHistoryCount"
  | "actions.outcomeHistoryTruncated"
  | "actions.outcomeHistoryLoadFailed"
  | "actions.lessonHeading"
  | "actions.closePreparation"
  | "actions.executePrep"
  | "actions.summaryHeading"
  | "actions.filterLabel"
  | "actions.filterAll"
  | "actions.filterOverdue"
  | "actions.filterEmpty"
  | "actions.openWork"
  | "actions.completedWork"
  | "actions.statusOpen"
  | "actions.statusInProgress"
  | "actions.statusDone"
  | "actions.statusCancelled"
  | "actions.hintNotStarted"
  | "actions.hintInProgress"
  | "actions.hintDone"
  | "actions.hintCancelled"
  | "actions.summarySr"
  | "actions.decisionDraft"
  | "actions.decisionUnderReview"
  | "actions.decisionAwaitingApproval"
  | "actions.decisionApproved"
  | "actions.decisionRejected"
  | "actions.decisionInExecution"
  | "actions.decisionCompleted"
  | "actions.decisionOutcomeReview"
  | "actions.decisionClosed"
  | "actions.prepLoadFailed"
  | "actions.prepCreateFailed"
  | "actions.prepNeedsOwnerDue"
  | "actions.prepApproveFailed"
  | "actions.prepDescription"
  | "actions.editPlan"
  | "actions.closePlan"
  | "actions.savePlan"
  | "actions.planSaveFailed"
  | "actions.planNeedsBoth"
  | "actions.modeManual"
  | "actions.modeSystem"
  | "actions.targetSystemPlaceholder"
  | "actions.summaryPlaceholder"
  | "actions.saving"
  | "actions.savePreparation"
  | "actions.intentPrepared"
  | "actions.intentApproved"
  | "actions.intentCancelled"
  | "actions.approvedBy"
  | "actions.approveHuman"
  | "actions.outcomeRequired"
  | "actions.outcomeSaveFailed"
  | "actions.measureWithKpi"
  | "actions.measureWithKpiHint"
  | "actions.measuring"
  | "actions.outcomeHeading"
  | "actions.outcomeImproved"
  | "actions.outcomeUnchanged"
  | "actions.outcomeWorsened"
  | "actions.outcomeNotePlaceholder"
  | "actions.lessonPlaceholder"
  | "actions.saveOutcomeFull"
  | "actions.expectedImpact"
  | "actions.expectedImpactBasis"
  | "actions.actualImpactHint"
  | "actions.actualImpactHeading"
  | "actions.actualImpactRecorded"
  | "actions.actualImpactAmount"
  | "actions.actualImpactCurrency"
  | "actions.actualImpactStart"
  | "actions.actualImpactEnd"
  | "actions.actualImpactEvidence"
  | "actions.actualImpactEvidencePlaceholder"
  | "actions.actualImpactAmountRequired"
  | "actions.actualImpactAmountInvalid"
  | "actions.actualImpactCurrencyInvalid"
  | "actions.actualImpactStartInvalid"
  | "actions.actualImpactEndInvalid"
  | "actions.actualImpactRangeInvalid"
  | "actions.actualImpactEvidenceTooLong"
  | "actions.variancePreview"
  | "actions.variancePreviewNoPercent"
  | "actions.varianceCurrencyMismatch"
  | "actions.attemptStatus"
  | "actions.attemptLoading"
  | "actions.attemptNone"
  | "actions.attemptUnreadable"
  | "actions.attemptLoadFailed"
  | "actions.attemptLoadFailedHttp"
  | "actions.pending"
  | "actions.succeeded"
  | "actions.failed"
  | "actions.notAvailable"
  | "actions.startedAt"
  | "actions.finishedAt"
  | "actions.noResultYet"
  | "actions.providerHttp"
  | "actions.providerResponse"
  | "actions.reference"
  | "actions.errorCode"
  | "actions.executionError"
  | "connectors.subtitle"
  | "connectors.loading"
  | "connectors.loadFailed"
  | "connectors.loadFailedHttp"
  | "connectors.catalogHeading"
  | "connectors.statusReady"
  | "connectors.statusRequiresCredentials"
  | "connectors.statusPlanned"
  | "connectors.newConnection"
  | "connectors.connectionName"
  | "connectors.baseUrlPlaceholder"
  | "connectors.apiPathPlaceholder"
  | "connectors.entityCustomer"
  | "connectors.entitySupplier"
  | "connectors.entityEmployee"
  | "connectors.entityProduct"
  | "connectors.entityOrder"
  | "connectors.entityInvoice"
  | "connectors.entityPayment"
  | "connectors.entityAccount"
  | "connectors.entityProject"
  | "connectors.entityInventory"
  | "connectors.entityOrderLine"
  | "connectors.entityProductionRun"
  | "connectors.entityResourceUsage"
  | "connectors.entityShipment"
  | "connectors.entityAssetFailure"
  | "connectors.entityCashMovement"
  | "connectors.entityShift"
  | "connectors.entityMeasurement"
  | "connectors.entityZoneBalance"
  | "connectors.entityPriceHistory"
  | "connectors.entityEvent"
  | "connectors.entityProductionBatch"
  | "connectors.entityTrip"
  | "connectors.entityFlightLeg"
  | "connectors.entityAircraftTurnaround"
  | "connectors.entityCareUnitPeriod"
  | "connectors.entityServiceRequest"
  | "connectors.entityProcurementProcess"
  | "connectors.entityBudgetLine"
  | "connectors.authNone"
  | "connectors.authBearer"
  | "connectors.authApiKey"
  | "connectors.authBasic"
  | "connectors.authOAuth2"
  | "connectors.secretOAuthPlaceholder"
  | "connectors.secretEnvPlaceholder"
  | "connectors.oauthClientIdPlaceholder"
  | "connectors.oauthScopePlaceholder"
  | "connectors.idFieldPlaceholder"
  | "connectors.recordsPathPlaceholder"
  | "connectors.sqlConnectionEnvLabel"
  | "connectors.sqlQueryLabel"
  | "connectors.sqlCheckpointHelp"
  | "connectors.sqlSecurityHelp"
  | "connectors.soapNote"
  | "connectors.soapEndpointLabel"
  | "connectors.soapVersionLabel"
  | "connectors.soapActionLabel"
  | "connectors.soapActionPlaceholder"
  | "connectors.soapOperationLabel"
  | "connectors.soapOperationPlaceholder"
  | "connectors.soapNamespaceLabel"
  | "connectors.soapResponseElementLabel"
  | "connectors.soapResponseElementPlaceholder"
  | "connectors.soapRecordsPathLabel"
  | "connectors.soapRecordsPathPlaceholder"
  | "connectors.soapAuthLabel"
  | "connectors.soapAuthBasic"
  | "connectors.soapAuthApiKey"
  | "connectors.soapSecretEnvLabel"
  | "connectors.soapApiKeyHeaderLabel"
  | "connectors.soapUpdatedSinceLabel"
  | "connectors.soapUpdatedSincePlaceholder"
  | "connectors.soapMaxRecordsLabel"
  | "connectors.soapMaxRecordsPlaceholder"
  | "connectors.soapParametersLabel"
  | "connectors.soapParametersJsonInvalid"
  | "connectors.soapMaxRecordsInvalid"
  | "connectors.soapPaginationLabel"
  | "connectors.soapPaginationNone"
  | "connectors.soapPaginationPage"
  | "connectors.soapPaginationCursor"
  | "connectors.soapPageParamLabel"
  | "connectors.soapPageSizeParamLabel"
  | "connectors.soapPageSizeLabel"
  | "connectors.soapCursorParamLabel"
  | "connectors.soapCursorPathLabel"
  | "connectors.soapMaxPagesLabel"
  | "connectors.soapPageSizeInvalid"
  | "connectors.soapMaxPagesInvalid"
  | "connectors.wsdlUrlLabel"
  | "connectors.wsdlDiscover"
  | "connectors.wsdlDiscovering"
  | "connectors.wsdlEndpointChoiceLabel"
  | "connectors.wsdlEndpointChoicePlaceholder"
  | "connectors.wsdlOperationLabel"
  | "connectors.wsdlOperationPlaceholder"
  | "connectors.wsdlNote"
  | "connectors.wsdlFilled"
  | "connectors.wsdlRecordsPathManual"
  | "connectors.wsdlUnqualified"
  | "connectors.wsdlSkipped"
  | "connectors.wsdlUrlRequired"
  | "connectors.soapWsseLabel"
  | "connectors.soapWsseNone"
  | "connectors.soapWsseDigest"
  | "connectors.soapWsseUsernameEnvLabel"
  | "connectors.soapWssePasswordEnvLabel"
  | "connectors.soapWsseNote"
  | "connectors.soapWsseAuthConflict"
  | "connectors.updatedAtFieldPlaceholder"
  | "connectors.paginationPage"
  | "connectors.paginationNone"
  | "connectors.paginationNextLink"
  | "connectors.nextLinkPathAria"
  | "connectors.fieldMapLabel"
  | "connectors.kpiFieldMapLabel"
  | "connectors.computedKpiMapLabel"
  | "connectors.computedKpiMapHelp"
  | "connectors.computedKpiPlaceholder"
  | "connectors.kpiObservedAtPlaceholder"
  | "connectors.eventTypePlaceholder"
  | "connectors.eventSubjectPlaceholder"
  | "connectors.eventTimePlaceholder"
  | "connectors.saving"
  | "connectors.saveConnection"
  | "connectors.selectConnectorFirst"
  | "connectors.fieldMapJsonInvalid"
  | "connectors.kpiFieldMapJsonInvalid"
  | "connectors.computedKpiMapJsonInvalid"
  | "connectors.defaultConnectorName"
  | "connectors.saveFailed"
  | "connectors.saveFailedHttp"
  | "connectors.connectionCreated"
  | "connectors.syncFailed"
  | "connectors.syncFailedHttp"
  | "connectors.syncSummary"
  | "connectors.intelligenceGenerated"
  | "connectors.intelligenceSkipped"
  | "connectors.intelligenceFailed"
  | "connectors.mappingLoadFailed"
  | "connectors.mappingLoadFailedHttp"
  | "connectors.mappingJsonInvalid"
  | "connectors.mappingApproveFailed"
  | "connectors.mappingApproveFailedHttp"
  | "connectors.mappingApproved"
  | "connectors.scheduleUpdateFailed"
  | "connectors.scheduleUpdateFailedHttp"
  | "connectors.scheduleDisabled"
  | "connectors.scheduleSet"
  | "connectors.scheduleValidation"
  | "connectors.schedulerRunFailed"
  | "connectors.schedulerRunFailedHttp"
  | "connectors.schedulerSummary"
  | "connectors.schedulerIntelligenceSummary"
  | "connectors.schedulerIntelligenceSkipped"
  | "connectors.schedulerIntelligenceFailed"
  | "connectors.scheduleOff"
  | "connectors.durationDays"
  | "connectors.durationHours"
  | "connectors.durationMinutes"
  | "connectors.scheduleHealthHeading"
  | "connectors.checkedAt"
  | "connectors.notMeasured"
  | "connectors.scheduledConnections"
  | "connectors.due"
  | "connectors.staleRunning"
  | "connectors.consecutiveFailures"
  | "connectors.healthNextLast"
  | "connectors.healthDelay"
  | "connectors.healthErrors"
  | "connectors.scheduleHealthy"
  | "connectors.scheduleDue"
  | "connectors.scheduleOverdue"
  | "connectors.scheduleRunning"
  | "connectors.scheduleStale"
  | "connectors.scheduleFailing"
  | "connectors.scheduleUnscheduled"
  | "connectors.schedulerNotRun"
  | "connectors.connectionsHeading"
  | "connectors.schedulerRunning"
  | "connectors.runDue"
  | "connectors.noConnections"
  | "connectors.history"
  | "connectors.mappingApproval"
  | "connectors.syncNow"
  | "connectors.uploadFile"
  | "connectors.fileKindLabel"
  | "connectors.fileHelp"
  | "connectors.scheduleLabel"
  | "connectors.scheduleIntervalWithMinutes"
  | "connectors.nextScheduled"
  | "connectors.scheduleIntervalMinutesAria"
  | "connectors.minutesPlaceholder"
  | "connectors.saveInterval"
  | "connectors.close"
  | "connectors.scheduleHelp"
  | "connectors.syncIssue"
  | "connectors.syncIssueNoError"
  | "connectors.retry"
  | "connectors.retryAdviceRateLimit"
  | "connectors.retryAdviceTransient"
  | "connectors.retryAdviceAuth"
  | "connectors.retryAdviceManual"
  | "connectors.records"
  | "connectors.none"
  | "connectors.intelligenceTransfer"
  | "connectors.noRunHistory"
  | "connectors.runTriggerScheduled"
  | "connectors.runTriggerManual"
  | "connectors.runStatusSuccess"
  | "connectors.runStatusFailed"
  | "connectors.runStatusRunning"
  | "connectors.runHistoryLine"
  | "connectors.sourceSchemaSummary"
  | "connectors.sourceFields"
  | "connectors.suggestions"
  | "connectors.noSafeSuggestion"
  | "connectors.mappingApprovedVersion"
  | "connectors.mappingSchemaSummary"
  | "connectors.noSchemaObservation"
  | "connectors.addSuggestionsToDraft"
  | "connectors.mappingConflicts"
  | "connectors.mappingFieldLabel"
  | "connectors.approving"
  | "connectors.approveNewVersion"
  | "connectors.mappingVersionHistory"
  | "connectors.testConnection"
  | "connectors.testingConnection"
  | "connectors.testSucceeded"
  | "connectors.testFailed"
  | "connectors.testFailedHttp"
  | "connectors.testConnectionFailedFallback"
  | "connectors.testMissingFields"
  | "connectors.footnote"
  | "forecast.subtitle"
  | "forecast.loading"
  | "forecast.forbidden"
  | "forecast.kpiListLoadFailedHttp"
  | "forecast.loadFailed"
  | "forecast.anomaliesLoadFailed"
  | "forecast.retry"
  | "forecast.noSeries"
  | "forecast.kpiDataLink"
  | "forecast.noSeriesHelp"
  | "forecast.seriesNumeric"
  | "forecast.earlyWarning"
  | "forecast.anomalyScore"
  | "forecast.above"
  | "forecast.below"
  | "forecast.medianMadNote"
  | "forecast.persistSignals"
  | "forecast.persistingSignals"
  | "forecast.signalsGenerated"
  | "forecast.signalsFailed"
  | "forecast.signalsFailedHttp"
  | "forecast.calculating"
  | "forecast.forecastLoadFailed"
  | "forecast.forecastLoadFailedHttp"
  | "forecast.evidenceHeading"
  | "forecast.evidenceLevel"
  | "forecast.missingInResponse"
  | "forecast.evidenceUnknown"
  | "forecast.evidenceHigh"
  | "forecast.evidenceMedium"
  | "forecast.evidenceLow"
  | "forecast.backtestMae"
  | "forecast.maeMissing"
  | "forecast.dataFreshness"
  | "forecast.lastObservationTime"
  | "forecast.lastObservationMissing"
  | "forecast.uncertaintyRange"
  | "forecast.firstPeriodP10P90"
  | "forecast.p10P90Missing"
  | "forecast.insufficientEvidenceBody"
  | "forecast.assumptionsHeading"
  | "forecast.noAssumptions"
  | "forecast.modelNaive"
  | "forecast.modelMovingAverage"
  | "forecast.modelRidge"
  | "forecast.beatsBaseline"
  | "forecast.usesBaseline"
  | "forecast.experimental"
  | "forecast.experimentalWhy"
  | "forecast.modelSes"
  | "forecast.modelLinearTrend"
  | "forecast.modelSeasonalNaive"
  | "forecast.modelSeasonalGrowth"
  | "forecast.chartAria"
  | "forecast.insufficientData"
  | "forecast.ambiguousSources"
  | "forecast.sourceScope"
  | "forecast.sourceOrg"
  | "forecast.sourceMerged"
  | "forecast.sourcesCount"
  | "forecast.addMissingHistory"
  | "forecast.intervalAdjusted"
  | "forecast.selectedModel"
  | "forecast.period"
  | "forecast.modelComparisonHeading"
  | "forecast.tableModel"
  | "forecast.tableMae"
  | "forecast.tableRmse"
  | "forecast.tableMape"
  | "forecast.tablePoints"
  | "forecast.provenanceHeading"
  | "forecast.engine"
  | "forecast.observations"
  | "forecast.evidenceMae"
  | "forecast.calibrationHeading"
  | "forecast.saving"
  | "forecast.saveSnapshot"
  | "forecast.calibrationDescription"
  | "forecast.snapshotSaveFailed"
  | "forecast.snapshotSaved"
  | "forecast.measured"
  | "forecast.pendingCount"
  | "forecast.rangeHit"
  | "forecast.hitsMisses"
  | "forecast.meanAbsError"
  | "forecast.lastRecord"
  | "forecast.actual"
  | "forecast.insideRange"
  | "forecast.outsideRange"
  | "forecast.absError"
  | "forecast.evaluationPending"
  | "forecast.scopeMismatchCount"
  | "forecast.scopeMismatchOtherSource"
  | "forecast.scopeMismatchContract"
  | "forecast.scopeMismatchLegacy"
  | "forecast.snapshotScope"
  | "forecast.noSnapshots"
  | "costPressure.heading"
  | "costPressure.intro"
  | "costPressure.scenario"
  | "costPressure.category"
  | "costPressure.pct"
  | "costPressure.run"
  | "costPressure.loading"
  | "costPressure.noSales"
  | "costPressure.current"
  | "costPressure.steady"
  | "costPressure.revenue"
  | "costPressure.month"
  | "costPressure.points"
  | "costPressure.topImpacts"
  | "costPressure.noImpacts"
  | "costPressure.colProduct"
  | "costPressure.colPrice"
  | "costPressure.colCostNow"
  | "costPressure.colCostNew"
  | "costPressure.colCover"
  | "costPressure.colImpact"
  | "costPressure.colKeepPrice"
  | "costPressure.excluded"
  | "costPressure.meta"
  | "costPressure.assumptionsHeading"
  | "costPressure.assumeWindow"
  | "costPressure.assumeFifo"
  | "costPressure.assumeCost"
  | "costPressure.assumePrice"
  | "costPressure.extHeading"
  | "costPressure.extIntro"
  | "costPressure.extMonthly"
  | "costPressure.extThreeMonth"
  | "costPressure.extInput"
  | "costPressure.extStale"
  | "costPressure.extNoInputs"
  | "costPressure.extSource"
  | "costPressure.failed"
  | "forecast.retentionPolicy"
  | "forecast.noArchiveCandidates"
  | "forecast.archiveCandidates"
  | "ledger.subtitle"
  | "ledger.loading"
  | "ledger.unauthorized"
  | "ledger.forbidden"
  | "ledger.loadFailedHttp"
  | "ledger.loadFailed"
  | "ledger.empty"
  | "ledger.totalDecisions"
  | "ledger.withOutcome"
  | "ledger.withVerifiedMeasurement"
  | "ledger.improved"
  | "ledger.worsened"
  | "ledger.executionHeading"
  | "ledger.executionSummary"
  | "ledger.statusOpen"
  | "ledger.statusInProgress"
  | "ledger.statusDone"
  | "ledger.statusCancelled"
  | "ledger.economicsHeading"
  | "ledger.economicsSummary"
  | "ledger.economicsLine"
  | "ledger.economicsVariance"
  | "ledger.learningHeading"
  | "ledger.learningAcceptance"
  | "ledger.rangeAccuracy"
  | "ledger.rangeHits"
  | "ledger.rangeCoverage"
  | "ledger.rangeEvaluable"
  | "ledger.rangeGaps"
  | "ledger.acceptedRejected"
  | "ledger.modifiedCount"
  | "ledger.confidenceBuckets"
  | "ledger.bucketCount"
  | "ledger.lowSample"
  | "ledger.tableConfidence"
  | "ledger.tableDecisions"
  | "ledger.tableResolved"
  | "ledger.tableImprovement"
  | "ledger.tableRangeHit"
  | "ledger.sampleCount"
  | "ledger.calibrationHeading"
  | "ledger.calibrationInsufficient"
  | "ledger.calibrationDerived"
  | "ledger.tableSample"
  | "ledger.tableObservedImprovement"
  | "ledger.tableAssessment"
  | "ledger.tableAdjustedConfidence"
  | "ledger.directionOverconfident"
  | "ledger.directionAligned"
  | "ledger.directionUnderconfident"
  | "ledger.gapPoints"
  | "ledger.samplesNeeded"
  | "ledger.confidenceValue"
  | "ledger.choiceAccepted"
  | "ledger.choiceRejected"
  | "ledger.choiceModified"
  | "ledger.stateDraft"
  | "ledger.stateUnderReview"
  | "ledger.stateAwaitingApproval"
  | "ledger.stateApproved"
  | "ledger.stateRejected"
  | "ledger.stateInExecution"
  | "ledger.stateCompleted"
  | "ledger.stateOutcomeReview"
  | "ledger.stateClosed"
  | "ledger.actionOpen"
  | "ledger.actionInProgress"
  | "ledger.actionDone"
  | "ledger.actionCancelled"
  | "ledger.entryMeta"
  | "ledger.resultImproved"
  | "ledger.resultUnchanged"
  | "ledger.resultWorsened"
  | "ledger.resultPending"
  | "ledger.executionLabel"
  | "ledger.executionMeta"
  | "ledger.decisionState"
  | "ledger.dueDate"
  | "ledger.note"
  | "ledger.noExecution"
  | "ledger.businessImpact"
  | "ledger.expectedNumeric"
  | "ledger.rangeText"
  | "ledger.basis"
  | "ledger.assumptions"
  | "ledger.actual"
  | "ledger.variance"
  | "ledger.varianceUnavailable"
  | "ledger.evidence"
  | "ledger.outcome"
  | "ledger.lesson"
  | "ledger.verifiedMeasurement"
  | "ledger.measurementLine"
  | "ledger.measurementSource"
  | "ledger.measurementWindow"
  | "ledger.measurementMethod"
  | "ledger.measurementDefinition"
  | "ledger.measurementCausality"
  | "ledger.versionHashOnly"
  | "ledger.approvalProvenance"
  | "ledger.directionLowerIsBetter"
  | "ledger.directionHigherIsBetter"
  | "ledger.percentBaseZero"
  | "ledger.rateNoSample"
  | "audit.subtitle"
  | "audit.limitLabel"
  | "audit.limitOption"
  | "audit.verify"
  | "audit.verifying"
  | "audit.eventsHeading"
  | "audit.loading"
  | "audit.empty"
  | "audit.unauthorized"
  | "audit.forbidden"
  | "audit.invalidRequest"
  | "audit.loadFailed"
  | "audit.retry"
  | "audit.loadFailedHttp"
  | "audit.verifyMissing"
  | "audit.verifyFailed"
  | "audit.chainValid"
  | "audit.chainInvalid"
  | "audit.checkedSkipped"
  | "audit.firstBroken"
  | "audit.tableTime"
  | "audit.tableActor"
  | "audit.tableType"
  | "audit.tableSummary"
  | "audit.tableDetail"
  | "audit.tableHash"
  | "audit.type.login"
  | "audit.type.sessions_revoked"
  | "audit.type.session_revoked"
  | "audit.type.password_changed"
  | "audit.type.user_created"
  | "audit.type.user_updated"
  | "audit.type.api_key_created"
  | "audit.type.api_key_revoked"
  | "audit.type.business_profile_confirmed"
  | "audit.type.connector_config_created"
  | "audit.type.connector_schedule_updated"
  | "audit.type.connector_sync_completed"
  | "audit.type.connector_sync_failed"
  | "audit.type.connector_sync_succeeded"
  | "audit.type.bitrix24_connection_test"
  | "audit.type.data_ingested"
  | "audit.type.events_ingested"
  | "audit.type.document_ingested"
  | "audit.type.data_quality_quarantined"
  | "audit.type.data_quality_resolved"
  | "audit.type.decision_ledger_exported"
  | "audit.type.decision_state_updated"
  | "audit.type.decision_made"
  | "audit.type.decision_signal_linked"
  | "audit.type.action_created"
  | "audit.type.action_transition"
  | "audit.type.execution_intent_prepared"
  | "audit.type.execution_intent_approved"
  | "audit.type.causal_link_created"
  | "audit.type.causal_link_status_updated"
  | "audit.type.forecast_snapshot_created"
  | "audit.type.forecast_snapshots_captured"
  | "audit.type.kpi_point_deleted"
  | "audit.type.kpi_values_recorded"
  | "audit.type.kpi_drafts_generated"
  | "audit.type.local_migration"
  | "audit.type.outcome_recorded"
  | "audit.type.scenario_saved"
  | "audit.type.survivorship_policy_updated"
  | "audit.type.tais_decisions_seed"
  | "audit.type.tais_seed"
  | "audit.type.tais_seed_reset"
  | "audit.type.webhook_secret_rotated"
  | "settings.sessionSubtitle"
  | "settings.organization"
  | "settings.user"
  | "settings.role"
  | "settings.theme"
  | "settings.themeLight"
  | "settings.themeDark"
  | "settings.roleLabel"
  | "settings.dataMode"
  | "settings.demoData"
  | "settings.dataMode.demo"
  | "settings.dataMode.local"
  | "settings.dataMode.live"
  | "settings.dataMode.connectors"
  | "settings.aiModeLabel"
  | "settings.aiMode.evren"
  | "settings.aiMode.local"
  | "settings.aiMode.cloud"
  | "settings.aiMode.openaiCompatible"
  | "settings.aiMode.demo"
  | "settings.dbBackendLabel"
  | "settings.dbBackend.pglite"
  | "settings.dbBackend.postgres"
  | "settings.runtimeLoading"
  | "settings.runtimeLoadFailed"
  | "settings.runtimeRetry"
  | "settings.profileTitle"
  | "settings.profileAccent"
  | "settings.profileSubtitle"
  | "settings.companyName"
  | "settings.sector"
  | "settings.saved"
  | "settings.sector.aviation"
  | "settings.sector.customerops"
  | "settings.sector.agri"
  | "settings.sector.manufacturing"
  | "settings.sector.food"
  | "settings.sector.retail"
  | "settings.sector.logistics"
  | "settings.sector.finance"
  | "settings.sector.health"
  | "settings.sector.energy"
  | "settings.sector.other"
  | "settings.role.ceo"
  | "settings.role.finance"
  | "settings.role.hr"
  | "settings.role.operations"
  | "settings.role.bizdev"
  | "settings.role.product"
  | "settings.password.title"
  | "settings.password.help"
  | "settings.password.current"
  | "settings.password.new"
  | "settings.password.confirm"
  | "settings.password.currentRequired"
  | "settings.password.min"
  | "settings.password.max"
  | "settings.password.same"
  | "settings.password.mismatch"
  | "settings.password.failedHttp"
  | "settings.password.network"
  | "settings.password.success"
  | "settings.password.submitting"
  | "settings.password.submit"
  | "settings.sessions.title"
  | "settings.sessions.subtitle"
  | "settings.sessions.loading"
  | "settings.sessions.empty"
  | "settings.sessions.current"
  | "settings.sessions.other"
  | "settings.sessions.activeBadge"
  | "settings.sessions.started"
  | "settings.sessions.expires"
  | "settings.sessions.device"
  | "settings.sessions.lastSeen"
  | "settings.sessions.unknownDevice"
  | "settings.sessions.revoke"
  | "settings.sessions.revokeAll"
  | "settings.sessions.revoked"
  | "settings.sessions.failedHttp"
  | "settings.sessions.network"
  | "settings.users.title"
  | "settings.users.subtitle"
  | "settings.users.loading"
  | "settings.users.retry"
  | "settings.users.empty"
  | "settings.users.newTitle"
  | "settings.users.tempPasswordHelp"
  | "settings.users.email"
  | "settings.users.displayName"
  | "settings.users.role"
  | "settings.users.tempPassword"
  | "settings.users.created"
  | "settings.users.creating"
  | "settings.users.create"
  | "settings.users.failedHttp"
  | "settings.users.network"
  | "settings.users.passwordMin"
  | "settings.users.passwordMax"
  | "settings.users.statusActive"
  | "settings.users.statusDisabled"
  | "settings.users.status"
  | "settings.users.save"
  | "settings.users.saving"
  | "settings.users.resetPassword"
  | "settings.users.resetPasswordAria"
  | "settings.users.statusAria"
  | "settings.users.saveAria"
  | "settings.users.newPassword"
  | "settings.users.cancel"
  | "settings.users.passwordReset"
  | "settings.users.passwordHelp"
  | "settings.users.role.board"
  | "settings.users.role.ceo"
  | "settings.users.role.clevel"
  | "settings.users.role.dept_manager"
  | "settings.users.role.risk_manager"
  | "settings.users.role.analyst"
  | "settings.users.role.auditor"
  | "settings.users.role.data_admin"
  | "settings.users.role.sys_admin"
  | "settings.users.role.owner"
  | "dataQuality.subtitle"
  | "dataQuality.filterPending"
  | "dataQuality.filterAll"
  | "dataQuality.exportCsv"
  | "dataQuality.restrictedTitle"
  | "dataQuality.restrictedBody"
  | "dataQuality.truncated"
  | "dataQuality.loading"
  | "dataQuality.emptyPending"
  | "dataQuality.emptyAll"
  | "dataQuality.noticeAcceptProposed"
  | "dataQuality.noticeKeepExisting"
  | "dataQuality.noticeResolved"
  | "dataQuality.noticeDiscarded"
  | "dataQuality.errorUnauthorized"
  | "dataQuality.errorForbidden"
  | "dataQuality.errorHttp"
  | "dataQuality.errorNetwork"
  | "dataQuality.errorLoadFailed"
  | "dataQuality.actionApplyProposed"
  | "dataQuality.actionKeepExisting"
  | "dataQuality.actionResolved"
  | "dataQuality.actionDiscard"
  | "dataQuality.status.pending"
  | "dataQuality.status.resolved"
  | "dataQuality.status.discarded"
  | "alerts.subtitle"
  | "alerts.empty"
  | "alerts.loading"
  | "alerts.loadFailed"
  | "alerts.retry"
  | "alerts.recommendedAction"
  | "alerts.serviceType"
  | "alerts.customer"
  | "alerts.location"
  | "alerts.rootCause"
  | "alerts.expectedImpact"
  | "alerts.confidence"
  | "alerts.confidenceValue"
  | "alerts.dataAsOf"
  | "alerts.sources"
  | "alerts.dbSignalNote"
  | "alerts.generateCaseDrafts"
  | "alerts.generatingCaseDrafts"
  | "alerts.caseDraftResult"
  | "alerts.caseDraftFailed"
  | "alerts.caseDraftFailedHttp"
  | "alerts.assignmentHeading"
  | "alerts.assignedTo"
  | "alerts.assignee"
  | "alerts.chooseAssignee"
  | "alerts.slaDeadline"
  | "alerts.slaDue"
  | "alerts.slaOverdue"
  | "alerts.assignmentSave"
  | "alerts.assignmentSaving"
  | "alerts.assignmentClear"
  | "alerts.assignmentSaved"
  | "alerts.assignmentCleared"
  | "alerts.assignmentFailed"
  | "alerts.openDecisions"
  | "alerts.warRoom"
  | "alerts.noNotes"
  | "alerts.notePlaceholder"
  | "alerts.statusFailed"
  | "alerts.noteSaveFailed"
  | "alerts.send"
  | "alerts.you"
  | "alerts.evidenceRef"
  | "alerts.severity.critical"
  | "alerts.severity.warning"
  | "alerts.severity.info"
  | "alerts.severity.healthy"
  | "alerts.status.open"
  | "alerts.status.resolved"
  | "alerts.status.handled"
  | "alerts.status.snoozed"
  | "alerts.status.escalated"
  | "alerts.evidenceType.task"
  | "alerts.evidenceType.complaint"
  | "alerts.evidenceType.deal"
  | "alerts.evidenceType.quality_issue"
  | "alerts.evidenceType.service_request"
  | "alerts.evidenceType.contract"
  | "alerts.rule.overdue_open_task"
  | "alerts.rule.sla_risk_task"
  | "alerts.rule.unassigned_task"
  | "alerts.rule.team_capacity_overload"
  | "alerts.rule.recurring_complaint"
  | "alerts.rule.stale_deal"
  | "alerts.rule.renewal_without_activity"
  | "alerts.rule.overdue_periodic_service"
  | "alerts.rule.recurring_quality_issue"
  | "alerts.rule.stale_data_source"
  | "alerts.rule.unmatched_service_request"
  | "alerts.rule.high_delay_critical_customer"
  | "alerts.serviceType.cleaning"
  | "alerts.serviceType.catering"
  | "alerts.serviceType.pest_control"
  | "alerts.serviceType.horeca"
  | "alerts.serviceType.property_mgmt"
  | "alerts.serviceType.office_mgmt"
  | "process.subtitle"
  | "process.loading"
  | "process.errorHttp"
  | "process.errorLoadFailed"
  | "process.cardSubjects"
  | "process.cardEvents"
  | "process.cardTransitionTypes"
  | "process.cardMedianCase"
  | "process.bottlenecksHeading"
  | "process.bottlenecksEmpty"
  | "process.bottleneckRow"
  | "process.transitionsHeading"
  | "process.colTransition"
  | "process.colCount"
  | "process.colMedian"
  | "process.colP90"
  | "process.coverageHeading"
  | "process.window"
  | "process.provenance"
  | "process.evidence.high"
  | "process.evidence.medium"
  | "process.evidence.low"
  | "process.duration.hours"
  | "process.duration.minutes"
  | "process.duration.seconds"
  | "process.event.lead.created"
  | "process.event.lead.opened"
  | "process.event.lead.assigned"
  | "process.event.lead.updated"
  | "process.event.lead.synced"
  | "process.event.call.started"
  | "process.event.call.completed"
  | "process.event.call.finished"
  | "process.event.session.started"
  | "process.event.session.ended"
  | "process.event.sale.started"
  | "process.event.sale.completed"
  | "process.event.department.snapshot"
  | "integrations.subtitle"
  | "integrations.tab.ingestion"
  | "integrations.tab.csv"
  | "integrations.tab.oauth"
  | "integrations.tab.webhook"
  | "integrations.tab.apiKeys"
  | "integrations.errorUnknown"
  | "integrations.ingestion.description"
  | "integrations.ingestion.selectedFile"
  | "integrations.ingestion.placeholder"
  | "integrations.ingestion.submit"
  | "integrations.ingestion.submitting"
  | "integrations.ingestion.noFields"
  | "integrations.csv.description"
  | "integrations.csv.sectorFallback"
  | "integrations.csv.reportTitle"
  | "integrations.csv.templatePeriodHeader"
  | "integrations.csv.downloadTemplate"
  | "integrations.csv.periodLabel"
  | "integrations.csv.periodPlaceholder"
  | "integrations.csv.periodStart"
  | "integrations.csv.periodEnd"
  | "integrations.csv.preview"
  | "integrations.csv.assess"
  | "integrations.csv.assessing"
  | "integrations.csv.kpiSavedSuffix"
  | "integrations.csv.recommendation"
  | "integrations.csv.savedPrefix"
  | "integrations.csv.savedLink"
  | "integrations.csv.savedSuffix"
  | "integrations.bitrix24.demoBadge"
  | "integrations.bitrix24.connectedBadge"
  | "integrations.bitrix24.unconfiguredBadge"
  | "integrations.bitrix24.modeLine"
  | "integrations.bitrix24.modeDemo"
  | "integrations.bitrix24.modeLive"
  | "integrations.bitrix24.notSynced"
  | "integrations.bitrix24.companies"
  | "integrations.bitrix24.deals"
  | "integrations.bitrix24.tasks"
  | "integrations.bitrix24.activities"
  | "integrations.bitrix24.users"
  | "integrations.bitrix24.serviceRequests"
  | "integrations.bitrix24.complaints"
  | "integrations.bitrix24.qualityRecords"
  | "integrations.oauth.description"
  | "integrations.oauth.soon"
  | "integrations.oauth.connect"
  | "integrations.webhook.sessionRequired"
  | "integrations.webhook.configUnavailable"
  | "integrations.webhook.loading"
  | "integrations.webhook.descriptionPrefix"
  | "integrations.webhook.descriptionLive"
  | "integrations.webhook.descriptionSuffix"
  | "integrations.webhook.delivery"
  | "integrations.webhook.endpointActive"
  | "integrations.webhook.urlLabel"
  | "integrations.webhook.secretLabel"
  | "integrations.webhook.show"
  | "integrations.webhook.hide"
  | "integrations.webhook.rotate"
  | "integrations.webhook.headersLabel"
  | "integrations.webhook.exampleLabel"
  | "integrations.apiKeys.loadFailed"
  | "integrations.apiKeys.loading"
  | "integrations.apiKeys.description"
  | "integrations.apiKeys.currentKeys"
  | "integrations.apiKeys.empty"
  | "integrations.apiKeys.colName"
  | "integrations.apiKeys.colPrefix"
  | "integrations.apiKeys.colScopes"
  | "integrations.apiKeys.colLastUsed"
  | "integrations.apiKeys.colStatus"
  | "integrations.apiKeys.neverUsed"
  | "integrations.apiKeys.revoked"
  | "integrations.apiKeys.active"
  | "integrations.apiKeys.revoking"
  | "integrations.apiKeys.revoke"
  | "integrations.apiKeys.newKey"
  | "integrations.apiKeys.namePlaceholder"
  | "integrations.apiKeys.create"
  | "integrations.apiKeys.creating"
  | "integrations.apiKeys.createFailed"
  | "integrations.apiKeys.scope.events_write"
  | "integrations.apiKeys.scope.read_advisors"
  | "integrations.apiKeys.scope.read_all"
  | "dataQuality.score.heading"
  | "dataQuality.score.overall"
  | "dataQuality.score.worst"
  | "dataQuality.score.noData"
  | "dataQuality.score.sample"
  | "dataQuality.score.total"
  | "dataQuality.score.sampled"
  | "dataQuality.score.filterLabel"
  | "dataQuality.score.allMetrics"
  | "dataQuality.score.error"
  | "dataQuality.score.dimension.completeness"
  | "dataQuality.score.dimension.validity"
  | "dataQuality.score.dimension.uniqueness"
  | "dataQuality.score.dimension.freshness"
  | "reports.subtitle"
  | "reports.dailyHeading"
  | "dashboard.routeLoading"
  | "reports.empty"
  | "reports.loading"
  | "reports.loadFailed"
  | "reports.retry"
  | "reports.downloadPdf"
  | "reports.delete"
  | "reports.deleteFailed"
  | "reports.deleteConfirm"
  | "reports.printHeader"
  | "reports.percent"
  | "reports.kpi.heading"
  | "reports.kpi.serverSourceHint"
  | "reports.kpi.source"
  | "reports.counselor.heading"
  | "reports.counselor.colName"
  | "reports.counselor.colAssigned"
  | "reports.counselor.colSales"
  | "reports.counselor.colAmount"
  | "reports.counselor.assignedLabel"
  | "reports.counselor.salesLabel"
  | "reports.counselor.amountLabel"
  | "reports.counselor.conversionLabel"
  | "reports.status.open"
  | "reports.status.in_progress"
  | "reports.status.done"
  | "ledger.exportCsv"
  | "trace.link"
  | "trace.title"
  | "trace.subtitle"
  | "trace.back"
  | "trace.loading"
  | "trace.loadFailed"
  | "trace.notFound"
  | "trace.summaryMissing"
  | "trace.summaryComplete"
  | "trace.step.data"
  | "trace.step.signals"
  | "trace.step.forecast"
  | "trace.step.case"
  | "trace.step.decision"
  | "trace.step.action"
  | "trace.step.outcome"
  | "trace.step.calibration"
  | "trace.missing.no_dataset"
  | "trace.missing.no_signal"
  | "trace.missing.no_forecast"
  | "trace.missing.no_decision"
  | "trace.missing.decision_not_accepted"
  | "trace.missing.no_plan"
  | "trace.missing.plan_awaiting_baseline"
  | "trace.missing.plan_no_measurable_kpi"
  | "trace.missing.no_action"
  | "trace.missing.not_measured"
  | "trace.missing.not_measured_due"
  | "trace.missing.no_outcome_no_calibration_effect"
  | "trace.f.id"
  | "trace.f.dataset"
  | "trace.f.observation"
  | "trace.f.severity"
  | "trace.f.status"
  | "trace.f.rawConfidence"
  | "trace.f.confidence"
  | "trace.f.rawUnknown"
  | "trace.f.choice"
  | "trace.f.decidedBy"
  | "trace.f.at"
  | "trace.f.kpi"
  | "trace.f.baseline"
  | "trace.f.direction"
  | "trace.f.measureAfter"
  | "trace.f.owner"
  | "trace.f.dueAt"
  | "trace.f.before"
  | "trace.f.after"
  | "trace.f.delta"
  | "trace.f.result"
  | "trace.f.method"
  | "trace.step.interim"
  | "trace.interim.note"
  | "trace.interim.none"
  | "trace.interim.unavailable"
  | "trace.f.phase"
  | "trace.f.phaseOfficial"
  | "trace.f.phaseInterim"
  | "trace.method.kpiBeforeAfter"
  | "trace.f.model"
  | "trace.f.range"
  | "trace.f.horizon"
  | "trace.f.bucket"
  | "trace.f.bucketSamples"
  | "trace.f.improvedRate"
  | "trace.f.atCreation"
  | "trace.f.outcomeCounted"
  | "trace.f.outcomeNotCounted"
  | "trace.f.linkNote"
  | "trace.f.verified"
  | "trace.f.declared"
  | "trace.f.noRecord"
  | "trace.dir.lower_is_better"
  | "trace.dir.higher_is_better"
  | "trace.sev.critical"
  | "trace.sev.warning"
  | "trace.sev.info"
  | "trace.st.open"
  | "trace.st.resolved"
  | "trace.st.acknowledged"
  | "trace.st.decided"
  | "trace.st.dismissed"
  | "trace.st.in_progress"
  | "trace.st.done"
  | "trace.st.cancelled"
  | "trace.f.manualDataset"
  | "trace.f.fileDataset"
  | "trace.res.improved"
  | "trace.res.unchanged"
  | "trace.res.worsened"
  | "trace.choice.accepted"
  | "trace.choice.rejected"
  | "trace.choice.modified"
  | "audit.exportCsv"
  | "forecast.exportCsv"
  | "decisions.subtitle"
  | "decisions.loading"
  | "decisions.noOpenCases"
  | "decisions.casesLoading"
  | "decisions.casesLoadFailed"
  | "decisions.casesRetry"
  | "decisions.closeAnalyzer"
  | "decisions.openAnalyzer"
  | "decisions.caseCounts"
  | "decisions.savedNotice"
  | "decisions.savedNoticeAction"
  | "decisions.savedNoticeRejected"
  | "decisions.savedNoticeRecorded"
  | "decisions.savedNoticeActionsLink"
  | "decisions.savedNoticeDismiss"
  | "decisions.defaultUser"
  | "decisions.decidedHeading"
  | "decisions.decidedBadge"
  | "decisions.unknownError"
  | "decisions.analyzer.dataHeading"
  | "decisions.analyzer.dataPlaceholder"
  | "decisions.analyzer.constraintsHeading"
  | "decisions.analyzer.constraintsHint"
  | "decisions.analyzer.deleteConstraint"
  | "decisions.analyzer.newConstraint"
  | "decisions.analyzer.addConstraint"
  | "decisions.analyzer.running"
  | "decisions.analyzer.run"
  | "decisions.analyzer.busyHint"
  | "decisions.analyzer.noData"
  | "decisions.severity.critical"
  | "decisions.severity.warning"
  | "decisions.severity.info"
  | "decisions.severity.healthy"
  | "decisions.cancel"
  | "decisions.yes"
  | "decisions.no"
  | "decisions.causal.heading"
  | "decisions.causal.count"
  | "decisions.causal.addLink"
  | "decisions.causal.empty"
  | "decisions.causal.loadFailed"
  | "decisions.causal.addFailed"
  | "decisions.causal.methodUnset"
  | "decisions.causal.dataQuality"
  | "decisions.causal.uncertainty"
  | "decisions.causal.confidenceUnit"
  | "decisions.causal.methodAria"
  | "decisions.causal.sampleAria"
  | "decisions.causal.dataQualityAria"
  | "decisions.causal.uncertaintyAria"
  | "decisions.causal.notePlaceholder"
  | "decisions.causal.addButton"
  | "decisions.causal.fromPlaceholder"
  | "decisions.causal.toPlaceholder"
  | "decisions.causal.suggestionsHeading"
  | "decisions.causal.suggestionsDisclaimer"
  | "decisions.causal.lagDays"
  | "decisions.causal.addSuggestion"
  | "decisions.causal.associationRate"
  | "decisions.trace.button"
  | "decisions.trace.title"
  | "decisions.trace.close"
  | "decisions.trace.loadFailed"
  | "decisions.trace.modelRun"
  | "decisions.trace.provider"
  | "decisions.trace.policy"
  | "decisions.trace.duration"
  | "decisions.trace.outputValid"
  | "decisions.trace.noRecord"
  | "decisions.trace.derived"
  | "decisions.trace.decision"
  | "decisions.trace.reason"
  | "decisions.trace.outcome"
  | "decisions.trace.action"
  | "decisions.trace.auditEvents"
  | "decisions.relation.observed_correlation"
  | "decisions.relation.inferred"
  | "decisions.relation.expert_confirmed"
  | "decisions.relation.data_confirmed"
  | "decisions.relation.disputed"
  | "decisions.causalMethod.randomized_controlled_trial"
  | "decisions.causalMethod.quasi_experimental"
  | "decisions.causalMethod.difference_in_differences"
  | "decisions.causalMethod.instrumental_variable"
  | "decisions.causalMethod.regression_adjustment"
  | "decisions.causalMethod.observational"
  | "decisions.causalMethod.expert_judgment"
  | "decisions.level.high"
  | "decisions.level.medium"
  | "decisions.level.low"
  | "decisions.options.noAction"
  | "decisions.options.saveFailed"
  | "decisions.impact.toggle"
  | "decisions.impact.value"
  | "decisions.impact.currency"
  | "decisions.impact.low"
  | "decisions.impact.high"
  | "decisions.impact.hint"
  | "decisions.impact.valueInvalid"
  | "decisions.impact.currencyInvalid"
  | "decisions.impact.rangeInvalid"
  | "decisions.choice.accepted"
  | "decisions.choice.rejected"
  | "decisions.choice.modified"
  | "decisions.options.feasibleHeading"
  | "decisions.options.noFeasible"
  | "decisions.options.infeasibleSummary"
  | "decisions.options.acceptRecommended"
  | "decisions.options.reject"
  | "decisions.options.orPickAnother"
  | "decisions.options.willAccept"
  | "decisions.options.willApplyOther"
  | "decisions.options.willReject"
  | "decisions.options.reasonOptional"
  | "decisions.options.reasonRequired"
  | "decisions.options.save"
  | "decisions.options.infeasibleBadge"
  | "decisions.options.recommendedBadge"
  | "decisions.options.constraint"
  | "decisions.options.feasibility"
  | "decisions.options.tradeoff"
  | "decisions.options.expectedOutcome"
  | "decisions.options.detailHide"
  | "decisions.options.detailShow"
  | "decisions.options.select"
  | "decisions.recommended"
  | "decisions.collapse"
  | "decisions.expand"
  | "decisions.percent"
  | "decisions.evidenceHeading"
  | "decisions.evidenceSource"
  | "decisions.assumptionsHeading"
  | "decisions.historicalHeading"
  | "decisions.counterfactualHeading"
  | "decisions.projectedImpact"
  | "decisions.timeHorizon"
  | "decisions.stateUpdateFailed"
  | "decisions.alternativesHeading"
  | "decisions.statusLine"
  | "decisions.state.approve"
  | "decisions.state.review"
  | "decisions.state.defer"
  | "decisions.reliability.verified"
  | "decisions.reliability.estimated"
  | "decisions.reliability.unknown"
  | "decisions.confidenceHeading"
  | "decisions.calibration.measured"
  | "decisions.calibration.rate"
  | "decisions.calibration.adjusted"
  | "decisions.calibration.insufficient"
  | "decisions.calibration.bucketInfo"
  | "decisions.calibration.overconfident"
  | "decisions.calibration.aligned"
  | "decisions.calibration.underconfident"
  | "discovery.subtitle"
  | "discovery.loadFailed"
  | "discovery.loadFailedHttp"
  | "discovery.analyzing"
  | "discovery.priorityRange"
  | "discovery.priorityUnique"
  | "discovery.selectPack"
  | "discovery.profileCurrent"
  | "discovery.confirmFailed"
  | "discovery.confirmFailedHttp"
  | "discovery.primaryHeading"
  | "discovery.confidence"
  | "discovery.subsectorPrefix"
  | "discovery.score"
  | "discovery.requiresConfirmation"
  | "discovery.diversified"
  | "discovery.evidenceHeading"
  | "discovery.noEvidence"
  | "discovery.noSignal"
  | "discovery.connectLink"
  | "discovery.connectHintBefore"
  | "discovery.kpiLink"
  | "discovery.connectHintAfter"
  | "discovery.contextHeading"
  | "discovery.confirmedProfile"
  | "discovery.noConfirmedProfile"
  | "discovery.confirmedAt"
  | "discovery.confirmedSubsector"
  | "discovery.profileStale"
  | "discovery.versionedBadge"
  | "discovery.packLabel"
  | "discovery.packPlaceholder"
  | "discovery.subsectorLabel"
  | "discovery.subsectorGeneral"
  | "discovery.confirmHint"
  | "discovery.confirming"
  | "discovery.confirm"
  | "discovery.alternativesHeading"
  | "discovery.kpiHeading"
  | "discovery.kpiEmpty"
  | "discovery.colStatus"
  | "discovery.colFormula"
  | "discovery.colObserved"
  | "discovery.colMissing"
  | "discovery.observedLine"
  | "discovery.observedInvalid"
  | "discovery.observedNone"
  | "discovery.observedManual"
  | "discovery.conceptsHeading"
  | "discovery.conceptsHint"
  | "discovery.conceptsCoverage"
  | "discovery.modelsHeading"
  | "discovery.modelsEmpty"
  | "discovery.modelNote"
  | "discovery.draftHeading"
  | "discovery.draftBadge"
  | "discovery.draftHint"
  | "discovery.draftExists"
  | "discovery.draftProposal"
  | "discovery.draftStale"
  | "discovery.draftEmpty"
  | "discovery.draftAck"
  | "discovery.draftCreate"
  | "discovery.draftCreating"
  | "discovery.draftCreated"
  | "discovery.draftCurrent"
  | "discovery.draftNeedAck"
  | "discovery.draftFailed"
  | "discovery.draftFailedHttp"
  | "discovery.availability.available"
  | "discovery.availability.partial"
  | "discovery.availability.unavailable"
  | "discovery.kpiEntityScope"
  | "discovery.kpiSplitScope"
  | "discovery.kpiNonNumeric"
  | "discovery.schemaHeading"
  | "discovery.schemaEmpty"
  | "discovery.recordCount"
  | "discovery.graphHeading"
  | "discovery.graphCounts"
  | "discovery.unresolved"
  | "discovery.multiSource"
  | "discovery.strongIdentity"
  | "discovery.sourceScoped"
  | "discovery.graphEmpty"
  | "discovery.goldenHeading"
  | "discovery.goldenEmpty"
  | "discovery.goldenMeta"
  | "discovery.conflicts"
  | "discovery.consistent"
  | "discovery.policyApplied"
  | "discovery.freshnessApplied"
  | "discovery.goldenNote"
  | "discovery.policyHeading"
  | "discovery.policyHint"
  | "discovery.policyEntityAria"
  | "discovery.policyNoSources"
  | "discovery.sourceMeta"
  | "discovery.sourcePolicyUpdated"
  | "discovery.sourceNoPolicy"
  | "discovery.priorityLabel"
  | "discovery.policySaving"
  | "discovery.policySave"
  | "discovery.policySaved"
  | "discovery.policySaveFailed"
  | "discovery.twinHeading"
  | "discovery.twinAsOf"
  | "discovery.twinEmpty"
  | "discovery.twinCanonical"
  | "discovery.twinOrders"
  | "discovery.twinRisks"
  | "discovery.twinNoFinancials"
  | "discovery.twinFinancialLine"
  | "discovery.twinUnclassified"
  | "discovery.twinHistorical"
  | "discovery.twinCurrent"
  | "discovery.twinAge"
  | "discovery.twinMinutes"
  | "discovery.twinStale"
  | "discovery.twinFresh"
  | "discovery.inputsHeading"
  | "discovery.inputsEntities"
  | "discovery.inputsNone"
  | "discovery.inputsSummary"
  | "discovery.missingHeading"
  | "discovery.catalogLine"
  | "kpiDrafts.pending"
  | "kpiDrafts.reviewLink"
  | "kpiDrafts.confirmedMessage"
  | "kpiDrafts.provenanceNote"
  | "kpiDrafts.otherPack"
  | "organization.subtitle"
  | "organization.sessionRequired"
  | "organization.forbidden"
  | "organization.loadFailed"
  | "organization.loadFailedHttp"
  | "organization.consolidationLoading"
  | "organization.consolidationLoadFailed"
  | "organization.consolidationLoadFailedHttp"
  | "organization.retry"
  | "organization.loading"
  | "organization.empty"
  | "organization.topDecisions"
  | "organization.confidence"
  | "organization.rootBadge"
  | "organization.totals.signals"
  | "organization.totals.decisions"
  | "organization.totals.actions"
  | "organization.totals.overdue"
  | "organization.metric.signals"
  | "organization.metric.decisions"
  | "organization.metric.actions"
  | "organization.metric.overdue"
  | "organization.severity.critical"
  | "organization.severity.high"
  | "organization.severity.medium"
  | "organization.severity.low"
  | "organization.kind.group"
  | "organization.kind.company"
  | "organization.kind.branch"
  | "storeOverview.heading"
  | "storeOverview.eyebrow"
  | "storeOverview.locationsListed"
  | "storeOverview.locationsTitle"
  | "storeOverview.selected"
  | "storeOverview.store"
  | "storeOverview.noCode"
  | "storeOverview.code"
  | "storeOverview.noParent"
  | "storeOverview.recordedWorkload"
  | "storeOverview.selectHint"
  | "storeOverview.tableTitle"
  | "storeOverview.tableDescription"
  | "storeOverview.description"
  | "storeOverview.count"
  | "storeOverview.signals"
  | "storeOverview.decisions"
  | "storeOverview.actions"
  | "storeOverview.overdue"
  | "storeOverview.parent"
  | "storeOverview.nameCode"
  | "storeOverview.country"
  | "storeOverview.currency"
  | "storeOverview.detail"
  | "storeOverview.select"
  | "storeOverview.loading"
  | "storeOverview.empty"
  | "storeOverview.forbidden"
  | "storeOverview.sessionRequired"
  | "storeOverview.migration"
  | "storeOverview.error"
  | "storeOverview.retry"
  | "storeOverview.search"
  | "storeOverview.sort"
  | "storeOverview.sortName"
  | "storeOverview.sortSignals"
  | "storeOverview.sortOverdue"
  | "storeOverview.noMatches"
  | "options.subtitle"
  | "options.criteriaHeading"
  | "options.addCriterion"
  | "options.criterionName"
  | "options.direction"
  | "options.higherIsBetter"
  | "options.lowerIsBetter"
  | "options.weight"
  | "options.remove"
  | "options.optionsHeading"
  | "options.addOption"
  | "options.colOption"
  | "options.optionName"
  | "options.reset"
  | "options.evaluating"
  | "options.evaluate"
  | "options.resultHeading"
  | "options.colScore"
  | "options.colPareto"
  | "options.colBestWorst"
  | "options.dominatedBy"
  | "options.onFrontier"
  | "options.allocationHeading"
  | "options.allocationDescription"
  | "options.addAllocation"
  | "options.colAllocation"
  | "options.colMin"
  | "options.colMax"
  | "options.colUnitValue"
  | "options.perUnit"
  | "options.allocationName"
  | "options.optimizing"
  | "options.optimize"
  | "options.statusOptimal"
  | "options.statusFeasible"
  | "options.statusInfeasible"
  | "options.infeasibleLine"
  | "options.allocationLine"
  | "options.methodLine"
  | "options.evaluateFailed"
  | "options.optimizeFailed"
  | "options.evaluateFailedHttp"
  | "options.optimizeFailedHttp"
  | "options.newOptionLabel"
  | "options.newAllocationLabel"
  | "advisors.subtitle"
  | "advisors.loadFailed"
  | "advisors.loadFailedHttp"
  | "advisors.forbidden"
  | "advisors.rateLimited"
  | "advisors.retry"
  | "advisors.timelineFailed"
  | "advisors.timelineFailedHttp"
  | "advisors.timelineRetry"
  | "advisors.sessionRequired"
  | "advisors.loading"
  | "advisors.empty"
  | "advisors.openTimeline"
  | "advisors.active"
  | "advisors.gap"
  | "advisors.unknownNoSession"
  | "advisors.unknownOffSession"
  | "advisors.metric.firstResponse"
  | "advisors.metric.noteAfterCall"
  | "advisors.metric.saleCycle"
  | "advisors.metric.abandoned"
  | "advisors.footer"
  | "advisors.note"
  | "advisors.modalTitle"
  | "advisors.close"
  | "advisors.modalEmpty"
  | "advisors.gapLine"
  | "advisors.minutes"
  | "advisors.hoursMinutes"
  | "aiSafety.alertTitle"
  | "aiSafety.alertBody"
  | "aiSafety.alertBodyMachine"
  | "aiSafety.alertBodyOther"
  | "aiSafety.hint.other"
  | "aiSafety.stepTitle"
  | "aiSafety.stepAfter"
  | "aiSafety.caseCategory"
  | "aiSafety.caseImpact"
  | "aiSafety.caseConfidence"
  | "aiSafety.caseSource"
  | "aiSafety.stepTradeoff"
  | "aiSafety.hint.fire"
  | "aiSafety.hint.chemical"
  | "aiSafety.hint.injury"
  | "aiSafety.hint.electric"
  | "aiSafety.hint.structure"
  | "aiSafety.hint.machine"
  | "aiSafety.hint.patient"
  | "aiSafety.hint.threat"
  | "aiSafety.defect"
  | "aiSafety.note"
  | "aiSafety.checkNumbers"
  | "aiSafety.missingNumbers"
  | "calc.title"
  | "calc.note"
  | "calc.modelTitle"
  | "calc.modelNote"
  | "calc.unused"
  | "calc.stockCover"
  | "calc.stockGap"
  | "calc.stockSlack"
  | "calc.minOrderCost"
  | "calc.minOrderDays"
  | "calc.priceUp"
  | "calc.priceDown"
  | "calc.offerSaves"
  | "calc.offerAboveNew"
  | "calc.offerAboveOld"
  | "calc.scrapUp"
  | "calc.scrapDown"
  | "calc.scrapCostUp"
  | "calc.scrapCostDown"
  | "calc.discount"
  | "calc.cashGap"
  | "calc.cashLeft"
  | "calc.cashAfterGap"
  | "calc.cashAfterLeft"
  | "calc.cashExpectedGap"
  | "calc.cashExpectedLeft"
  | "calc.cashExpectedLate"
  | "analysis.noProfile"
  | "analysis.subtitle"
  | "analysis.calc.fieldRequired"
  | "analysis.calc.fieldPositive"
  | "analysis.calc.fieldNonNegative"
  | "analysis.calc.noResult"
  | "analysis.loading"
  | "analysis.unknownError"
  | "analysis.analyzing"
  | "analysis.analyze"
  | "analysis.saveReport"
  | "analysis.savedReport"
  | "analysis.saveReportFailed"
  | "analysis.result.status"
  | "analysis.result.problem"
  | "analysis.result.action"
  | "analysis.tab.ai"
  | "analysis.tab.calculator"
  | "analysis.calculator.intro"
  | "analysis.byCategoryHeading"
  | "analysis.colService"
  | "analysis.colTotal"
  | "analysis.colOpen"
  | "analysis.colOverdue"
  | "analysis.byTeamHeading"
  | "analysis.colTeam"
  | "analysis.colOpenTask"
  | "analysis.colCapacity"
  | "analysis.colUtilization"
  | "analysis.byLocationHeading"
  | "analysis.noOpenWork"
  | "analysis.kpi.opsHealth"
  | "analysis.kpi.sla"
  | "analysis.kpi.teamCapacity"
  | "analysis.kpi.customerRisk"
  | "analysis.kpi.openDeals"
  | "analysis.kpi.upcomingRenewal"
  | "memory.subtitle"
  | "memory.statTotal"
  | "memory.statAcceptance"
  | "memory.statOutcome"
  | "memory.statSuccess"
  | "memory.tabDecisions"
  | "memory.tabAudit"
  | "memory.tabDocuments"
  | "memory.emptyDecisions"
  | "memory.emptyAudit"
  | "memory.actor"
  | "memory.docs.heading"
  | "memory.docs.intro"
  | "memory.docs.titlePlaceholder"
  | "memory.docs.typeTitle"
  | "memory.docs.roleHint"
  | "memory.docs.roleAny"
  | "memory.docs.roleCeo"
  | "memory.docs.roleSysAdmin"
  | "memory.docs.roleAuditor"
  | "memory.docs.textPlaceholder"
  | "memory.docs.adding"
  | "memory.docs.add"
  | "memory.docs.fileHeading"
  | "memory.docs.fileIntro"
  | "memory.docs.fileTitlePlaceholder"
  | "memory.docs.uploading"
  | "memory.docs.addFile"
  | "memory.docs.listHeading"
  | "memory.docs.listHeadingCount"
  | "memory.docs.loading"
  | "memory.docs.empty"
  | "memory.docs.chunkInfo"
  | "memory.docs.docsFailed"
  | "memory.docs.sessionRequired"
  | "memory.docs.uploadFailed"
  | "memory.docs.addFailed"
  | "memory.docs.added"
  | "memory.row.confidence"
  | "memory.row.recommendation"
  | "memory.row.applied"
  | "memory.row.reason"
  | "memory.row.outcomeHeading"
  | "memory.row.notePlaceholder"
  | "memory.row.save"
  | "memory.row.cancel"
  | "memory.row.record"
  | "memory.outcome.improved"
  | "memory.outcome.unchanged"
  | "memory.outcome.worsened"
  | "memory.choice.accepted"
  | "memory.choice.rejected"
  | "memory.choice.modified"
  | "memory.auditType.analysis_run"
  | "memory.auditType.case_generated"
  | "memory.auditType.decision_made"
  | "memory.auditType.outcome_recorded"
  | "memory.auditType.data_ingested"
  | "scenarios.subtitle"
  | "scenarios.loading"
  | "scenarios.runFailed"
  | "scenarios.unauthorized"
  | "scenarios.templatesFailed"
  | "scenarios.defaultName"
  | "scenarios.twinNeedCurrency"
  | "scenarios.twinRiskTitle"
  | "scenarios.twinRiskEvidence"
  | "scenarios.twinFailedHttp"
  | "scenarios.twinFailed"
  | "scenarios.namePlaceholder"
  | "scenarios.calculating"
  | "scenarios.compare"
  | "scenarios.calculateAndSave"
  | "scenarios.formula"
  | "scenarios.twinHeading"
  | "scenarios.twinDescription"
  | "scenarios.twinBusy"
  | "scenarios.twinCompare"
  | "scenarios.twinBalance"
  | "scenarios.twinDelta"
  | "scenarios.twinSummary"
  | "scenarios.twinCurrencyNew"
  | "scenarios.twinCurrencyExisting"
  | "scenarios.sensitivityHeading"
  | "scenarios.useMeasured"
  | "scenarios.bindingMismatch"
  | "kpiDenominator.issue.missing"
  | "kpiDenominator.issue.invalid_schema"
  | "kpiDenominator.issue.not_configurable"
  | "kpiDenominator.issue.unknown_kpi"
  | "kpiDenominator.issue.profile_mismatch"
  | "kpiDenominator.issue.org_mismatch"
  | "kpiDenominator.issue.definition_missing"
  | "kpiDenominator.issue.definition_stale"
  | "kpiDenominator.issue.unit_mismatch"
  | "kpiDenominator.issue.period_mismatch"
  | "kpiDenominator.issue.averaging_mismatch"
  | "kpiDenominator.issue.weight_field_required"
  | "kpiDenominator.issue.weight_field_forbidden"
  | "kpiDenominator.issue.field_conflict"
  | "kpiDenominator.invalidBody"
  | "kpiDenominator.issue.mode_mismatch"
  | "kpiDenominator.currencyNote"
  | "kpiDenominator.issue.snapshot_max_age_required"
  | "kpiDenominator.issue.snapshot_max_age_forbidden"
  | "kpiDenominator.maxAgeLabel"
  | "kpiDenominator.maxAge"
  | "kpiDenominator.days"
  | "kpiDenominator.granularity"
  | "kpiDenominator.granularity.month"
  | "kpiDenominator.granularity.day"
  | "kpiDenominator.approvedAt"
  | "kpiDenominator.rationale"
  | "kpiDenominator.averageNote"
  | "kpiAgg.reason.stale_snapshot"
  | "kpiDenominator.heading"
  | "kpiDenominator.help"
  | "kpiDenominator.active"
  | "kpiDenominator.fields"
  | "kpiDenominator.modeLabel"
  | "kpiDenominator.mode.period_end_snapshot"
  | "kpiDenominator.mode.period_average"
  | "kpiDenominator.averagingLabel"
  | "kpiDenominator.averaging.arithmetic"
  | "kpiDenominator.averaging.weighted"
  | "kpiDenominator.weightLabel"
  | "kpiDenominator.scopeLabel"
  | "kpiDenominator.scope"
  | "kpiDenominator.unitLabel"
  | "kpiDenominator.rationaleLabel"
  | "kpiDenominator.approve"
  | "kpiDenominator.revoke"
  | "kpiDenominator.formIncomplete"
  | "kpiAgg.reason.conflicting_snapshot"
  | "kpiDenominator.invalidAction"
  | "scenarios.bindingAmbiguous"
  | "scenarios.requiresData"
  | "scenarios.insufficientData"
  | "scenarios.invalidData"
  | "scenarios.reason.zero_denominator"
  | "scenarios.reason.inconsistent"
  | "scenarios.measuredBinding"
  | "scenarios.inputOrigins"
  | "scenarios.provenanceHeading"
  | "scenarios.engine"
  | "scenarios.calculatedAt"
  | "scenarios.limitsHeading"
  | "scenarios.saved"
  | "scenarios.sim.heading"
  | "scenarios.sim.p10"
  | "scenarios.sim.p50"
  | "scenarios.sim.p90"
  | "scenarios.sim.summary"
  | "scenarios.sim.probability"
  | "scenarios.sim.assumptionsHeading"
  | "scenarios.sim.assumptionLine"
  | "scenarios.sim.engineNote"
  | "kpi.subtitle"
  | "kpi.loadFailed"
  | "kpi.retry"
  | "kpi.needMetricAndValue"
  | "kpi.saveFailedHttp"
  | "kpi.saveFailed"
  | "kpi.deleteFailed"
  | "kpi.savedPoints"
  | "kpi.invalidDate"
  | "kpi.numericValue"
  | "kpi.bulkNoValidRows"
  | "kpi.newValue"
  | "kpi.metricPlaceholder"
  | "kpi.observedAtAria"
  | "kpi.valuePlaceholder"
  | "kpi.saving"
  | "kpi.save"
  | "kpi.bulkSummary"
  | "kpi.bulkSave"
  | "kpi.metricsHeading"
  | "kpi.goForecast"
  | "kpi.forecast"
  | "kpi.loading"
  | "kpi.emptyLabels"
  | "kpi.pointCounts"
  | "kpi.latestPoints"
  | "kpi.emptyPoints"
  | "kpiAgg.heading"
  | "kpiAgg.intro"
  | "kpiAgg.colPeriod"
  | "kpiAgg.colStatus"
  | "kpiAgg.colValue"
  | "kpiAgg.colRecords"
  | "kpiAgg.status.complete"
  | "kpiAgg.status.partial"
  | "kpiAgg.status.not_calculable"
  | "kpiAgg.records"
  | "kpiAgg.details"
  | "kpiAgg.method"
  | "kpiAgg.numerator"
  | "kpiAgg.denominator"
  | "kpiAgg.window"
  | "kpiAgg.sources"
  | "kpiAgg.reason.records_excluded"
  | "kpiAgg.reason.open_period"
  | "kpiAgg.reason.coverage_truncated"
  | "kpiAgg.reason.no_valid_records"
  | "kpiAgg.reason.zero_denominator"
  | "kpiAgg.reason.negative_period_total"
  | "kpiAgg.reason.incompatible_currency"
  | "kpiAgg.reason.share_out_of_range"
  | "kpiAgg.reason.negative_input"
  | "kpiAgg.reason.missing_inputs"
  | "kpiAgg.reason.invalid_inputs"
  | "kpi.colTime"
  | "kpi.colValue"
  | "kpi.delete"
  | "kpiUpload.heading"
  | "kpiUpload.help"
  | "kpiUpload.numberFormat"
  | "kpiUpload.fmtAuto"
  | "kpiUpload.fmtTr"
  | "kpiUpload.fmtEn"
  | "kpiUpload.preview"
  | "kpiUpload.commit"
  | "kpiUpload.mapping"
  | "kpiUpload.formatLong"
  | "kpiUpload.formatWide"
  | "kpiUpload.summary"
  | "kpiUpload.imported"
  | "kpiUpload.rowError"
  | "kpiUpload.failed"
  | "nav.sectorIntel"
  | "si.subtitle"
  | "si.loading"
  | "si.loadFailed"
  | "si.retry"
  | "si.step1"
  | "si.step2"
  | "si.step3"
  | "si.searchPlaceholder"
  | "si.searchNoResults"
  | "si.subsector"
  | "si.wholeSection"
  | "si.scale"
  | "si.scale.micro"
  | "si.scale.small"
  | "si.scale.medium"
  | "si.scale.large"
  | "si.model"
  | "si.model.b2b"
  | "si.model.b2c"
  | "si.model.mixed"
  | "si.model.public"
  | "si.pickPriorities"
  | "si.save"
  | "si.saving"
  | "si.change"
  | "si.browse"
  | "si.backToMine"
  | "si.scopeSection"
  | "si.scopeShared"
  | "si.evidenceSummary"
  | "si.ev.verified"
  | "si.ev.inference"
  | "si.ev.hypothesis"
  | "si.topProblems"
  | "si.yourPriority"
  | "si.chain.evidence"
  | "si.chain.impact"
  | "si.chain.cause"
  | "si.chain.solution"
  | "si.chain.action"
  | "si.chain.kpi"
  | "si.noSource"
  | "si.analyze"
  | "si.noTool"
  | "si.questions"
  | "si.needs"
  | "si.opportunities"
  | "si.risks"
  | "si.outlook"
  | "si.months"
  | "si.kpis"
  | "si.costDrivers"
  | "si.decisions"
  | "si.sources"
  | "si.recentConnected"
  | "si.tool.runConnected"
  | "si.tool.connectedHint"
  | "si.tool.measureTitle"
  | "si.tool.measureHint"
  | "si.tool.measure"
  | "si.tool.measured"
  | "si.clarityTitle"
  | "si.clarityAction"
  | "si.clarityHint"
  | "si.processes"
  | "si.outOfScope"
  | "dash.sector.title"
  | "dash.sector.empty"
  | "dash.sector.start"
  | "dash.sector.priority"
  | "dash.sector.continue"
  | "dash.sector.measurable"
  | "si.tier"
  | "si.fresh.current"
  | "si.fresh.aging"
  | "si.fresh.stale"
  | "si.proves"
  | "si.data"
  | "si.tool.required"
  | "si.tool.optional"
  | "si.tool.method"
  | "si.tool.runSample"
  | "si.tool.upload"
  | "si.tool.downloadSample"
  | "si.tool.running"
  | "si.tool.sampleBanner"
  | "si.tool.uploadBanner"
  | "si.tool.recommendation"
  | "si.tool.owner"
  | "si.tool.due"
  | "si.tool.successKpi"
  | "si.tool.target"
  | "si.tool.impact"
  | "si.tool.createCase"
  | "si.tool.caseCreated"
  | "si.tool.openDecisions"
  | "si.tool.failed"
  | "si.tool.close"
  | "si.recent"
  | "si.recentSample"
  | "si.recentUpload"
  | "si.recentCase"
  | "si.focusArea"
  | "si.link.ok"
  | "si.link.blocked"
  | "ops.usage24h"
  | "ops.notReported"
  | "ops.creditsRemaining"
  | "ops.respondedModel"
  | "alerts.kpi.title.risk"
  | "alerts.kpi.title.opportunity"
  | "alerts.kpi.title.unclassified"
  | "alerts.kpi.dirAbove"
  | "alerts.kpi.dirBelow"
  | "alerts.kpi.baseline"
  | "alerts.kpi.window"
  | "alerts.kpi.source"
  | "alerts.kpi.datasetFallback"
  | "alerts.kpi.scope"
  | "alerts.kpi.periodUnknown"
  | "alerts.kpi.frequency"
  | "alerts.kpi.unit"
  | "alerts.kpi.classification"
  | "alerts.kpi.class.risk"
  | "alerts.kpi.class.opportunity"
  | "alerts.kpi.class.unclassified"
  | "alerts.kpi.method"
  | "ops.scheduler.in_process"
  | "ops.scheduler.external_token"
  | "ops.scheduler.none"
  | "dashboard.setupIncomplete"
  | "dashboard.startSetup"
  | "ops.issue.ollama_down_cloud_fallback"
  | "ops.issue.ollama_down"
  | "ops.issue.openai_missing"
  | "ops.issue.deterministic"
  | "ops.issue.evren_key_missing"
  | "ops.issue.gemini_key_missing"
  | "ops.issue.cloud_fallback_missing"
  | "ops.subtitle"
  | "ops.governance"
  | "ops.principle"
  | "ops.architecture"
  | "ops.flow.0"
  | "ops.flow.1"
  | "ops.flow.2"
  | "ops.flow.3"
  | "ops.flow.4"
  | "ops.flow.5"
  | "ops.statusTitle"
  | "ops.statusSub"
  | "ops.refresh"
  | "ops.loading"
  | "ops.loadError"
  | "ops.httpError"
  | "ops.loadFailed"
  | "notFound.title"
  | "notFound.body"
  | "notFound.dashboard"
  | "notFound.login"
  | "ops.checkedAt"
  | "ops.database"
  | "ops.ai"
  | "ops.connectors"
  | "ops.dataQuality"
  | "ops.pipeline"
  | "ops.pipelineCounts"
  | "ops.lastFailure"
  | "ops.lastActivity"
  | "ops.none"
  | "ops.policy"
  | "ops.model"
  | "ops.credential"
  | "ops.credentialSet"
  | "ops.credentialMissing"
  | "ops.reachable"
  | "ops.unreachable"
  | "ops.runs24h"
  | "ops.validRuns"
  | "ops.failedRuns"
  | "ops.lastRealRun"
  | "ops.neverVerified"
  | "ops.testAi"
  | "ops.testing"
  | "ops.testOk"
  | "ops.testFail"
  | "ops.connectorCount"
  | "ops.failing"
  | "ops.overdue"
  | "ops.lastSuccess"
  | "ops.pending"
  | "ops.oldestPending"
  | "ops.states.ok"
  | "ops.states.degraded"
  | "ops.states.down"
  | "ops.states.not_configured"
  | "ops.states.no_data"
  | "ops.areas"
  | "ops.links.connectors"
  | "ops.links.quality"
  | "ops.links.audit"
  | "ops.links.executive"
  | "ops.open"
  | "kpi.govHeading"
  | "kpi.govHelp"
  | "kpi.govEmpty"
  | "kpi.govFormula"
  | "kpi.govUnit"
  | "kpi.govTarget"
  | "kpi.govWarn"
  | "kpi.govCritical"
  | "kpi.govValidate"
  | "kpi.govApprove"
  | "kpi.govValidateFailed"
  | "kpi.govApproveFailed"
  | "kpi.state.discovered"
  | "kpi.state.mapped"
  | "kpi.state.calculable"
  | "kpi.state.validated"
  | "kpi.state.approved"
  | "kpi.undefinedHeading"
  | "kpi.undefinedHelp"
  | "kpi.defineAction"
  | "kpi.defineHeading"
  | "kpi.defineHelp"
  | "kpi.defineProvenance"
  | "kpi.defineName"
  | "kpi.defineFormula"
  | "kpi.defineUnit"
  | "kpi.defineTarget"
  | "kpi.defineWarn"
  | "kpi.defineCritical"
  | "kpi.defineFrequency"
  | "kpi.defineSubmit"
  | "kpi.defineSaved"
  | "kpi.defineFailed"
  | "kpi.defineNeedName"
  | "kpi.defineNumeric"
  | "ask.subtitle"
  | "ask.placeholder"
  | "ask.submit"
  | "ask.example.risk"
  | "ask.example.openRisks"
  | "ask.example.overdue"
  | "ask.example.pending"
  | "ask.example.kpi"
  | "ask.example.cash"
  | "ask.example.dataQuality"
  | "ask.example.decision"
  | "ask.busy"
  | "ask.sessionRequired"
  | "ask.failed"
  | "ask.label.fact"
  | "ask.label.derived"
  | "ask.label.inference"
  | "ask.label.recommendation"
  | "ask.statementSource"
  | "ask.synthesisBy"
  | "ask.answerEvidence"
  | "ask.sourcesHeading"
  | "commandCenter.heading"
  | "commandCenter.modules"
  | "commandCenter.moduleOverview"
  | "commandCenter.moduleCritical"
  | "commandCenter.moduleDecision"
  | "commandCenter.moduleRisk"
  | "commandCenter.moduleOverviewHint"
  | "commandCenter.moduleCriticalHint"
  | "commandCenter.moduleDecisionHint"
  | "commandCenter.moduleRiskHint"
  | "commandCenter.riskDistribution"
  | "commandCenter.signalsTotal"
  | "commandCenter.forecastEyebrow"
  | "commandCenter.forecastDetail"
  | "commandCenter.forecastExpected"
  | "commandCenter.forecastAnomaly"
  | "commandCenter.forecastNoAnomaly"
  | "commandCenter.overdueDays"
  | "commandCenter.loading"
  | "commandCenter.error"
  | "commandCenter.errorTimeout"
  | "commandCenter.errorHttp"
  | "commandCenter.errorInvalid"
  | "commandCenter.errorNetwork"
  | "commandCenter.retry"
  | "commandCenter.lastActivity"
  | "commandCenter.noActivity"
  | "commandCenter.dataStatus"
  | "commandCenter.blockOpportunities"
  | "commandCenter.emptyOpportunities"
  | "commandCenter.notice.no_data"
  | "commandCenter.notice.no_kpi_mapping"
  | "commandCenter.notice.stale_data"
  | "commandCenter.notice.sync_failed"
  | "commandCenter.notice.pipeline_failed"
  | "commandCenter.notice.quality_pending"
  | "commandCenter.notice.kpi_undefined"
  | "commandCenter.notice.sector_focus_missing"
  | "commandCenter.notice.ai_unavailable"
  | "commandCenter.notice.ai_unreachable"
  | "commandCenter.focusKickerRecommended"
  | "commandCenter.focusKickerNext"
  | "commandCenter.briefDetail"
  | "commandCenter.ctaReviewDecision"
  | "commandCenter.ctaDecisionCenter"
  | "commandCenter.focusDecisionTitle"
  | "commandCenter.focusDecisionDetail"
  | "commandCenter.focusSignalTitle"
  | "commandCenter.focusSignalDetail"
  | "commandCenter.ctaReviewSignals"
  | "commandCenter.focusActionTitle"
  | "commandCenter.focusActionDetail"
  | "commandCenter.ctaReviewActions"
  | "commandCenter.focusOutcomeTitle"
  | "commandCenter.focusOutcomeDetail"
  | "commandCenter.ctaReviewOutcome"
  | "commandCenter.sourceDecision"
  | "commandCenter.sourceSignal"
  | "commandCenter.sourceAction"
  | "commandCenter.sourceOutcome"
  | "commandCenter.metaConfidence"
  | "commandCenter.metaSeverity"
  | "commandCenter.statusInProgress"
  | "commandCenter.statusOpen"
  | "commandCenter.metaStatusOwner"
  | "commandCenter.focusHeading"
  | "commandCenter.focusSubheading"
  | "commandCenter.developmentsHeading"
  | "commandCenter.viewAll"
  | "commandCenter.statDecisions"
  | "commandCenter.statSignals"
  | "commandCenter.statActions"
  | "commandCenter.statImproved"
  | "commandCenter.blockDecisions"
  | "commandCenter.emptyDecisions"
  | "commandCenter.blockDecisionOutcomes"
  | "commandCenter.emptyDecisionOutcomes"
  | "commandCenter.blockCriticalSignals"
  | "commandCenter.emptyCriticalSignals"
  | "commandCenter.emptyBrief"
  | "dailyBrief.heading"
  | "dailyBrief.loading"
  | "dailyBrief.error"
  | "dailyBrief.retry"
  | "dailyBrief.aiButton"
  | "dailyBrief.recordsButton"
  | "dailyBrief.synthesisRecords"
  | "dailyBrief.synthesisLlm"
  | "dailyBrief.slot.status"
  | "dailyBrief.slot.risk"
  | "dailyBrief.slot.impact"
  | "dailyBrief.slot.focus"
  | "dailyBrief.slot.followup"
  | "dailyBrief.basis.organization"
  | "dailyBrief.basis.sector"
  | "dailyBrief.basis.data_gap"
  | "dailyBrief.label.fact"
  | "dailyBrief.label.inference"
  | "dailyBrief.label.hypothesis"
  | "dailyBrief.label.recommendation"
  | "dailyBrief.noOperationalData"
  | "dailyBrief.noSectorContext"
  | "dailyBrief.packMismatch"
  | "dailyBrief.separation"
  | "dailyBrief.sources"
  | "dailyBrief.sectorNace"
  | "dailyBrief.sectorPack"
  | "dailyBrief.scale.micro"
  | "dailyBrief.scale.small"
  | "dailyBrief.scale.medium"
  | "dailyBrief.scale.large"
  | "dailyBrief.model.b2b"
  | "dailyBrief.model.b2c"
  | "dailyBrief.model.mixed"
  | "dailyBrief.model.public"
  | "dailyBrief.note.provider_unsupported"
  | "dailyBrief.note.llm_unavailable"
  | "dailyBrief.note.llm_output_rejected"
  | "dailyBrief.note.ai_gate"
  | "commandCenter.blockSignals"
  | "commandCenter.emptySignals"
  | "commandCenter.blockActions"
  | "commandCenter.blockActionsOverdue"
  | "commandCenter.emptyActions"
  | "commandCenter.emptyOverdue"
  | "commandCenter.blockOutcomes"
  | "commandCenter.emptyOutcomes"
  | "commandCenter.blockWorsened"
  | "commandCenter.emptyWorsened"
  | "commandCenter.briefHeading"
  | "commandCenter.briefConfidence"
  | "commandCenter.briefCurrent"
  | "commandCenter.briefImpact"
  | "commandCenter.briefNext"
  | "commandCenter.briefRecommended"
  | "commandCenter.briefRationale"
  | "commandCenter.briefCalibration"
  | "commandCenter.evidenceHeading"
  | "commandCenter.calibrationMeasured"
  | "commandCenter.calibrationInsufficient"
  | "commandCenter.calibrationNoteOverconfident"
  | "commandCenter.calibrationNoteAligned"
  | "commandCenter.calibrationNoteUnderconfident"
  | "commandCenter.reliabilityVerified"
  | "commandCenter.reliabilityEstimated"
  | "commandCenter.reliabilityUnknown"
  | "commandCenter.severityCritical"
  | "commandCenter.severityWarning"
  | "commandCenter.severityInfo"
  | "commandCenter.outcomeImproved"
  | "commandCenter.outcomeUnchanged"
  | "commandCenter.outcomeWorsened";

const DICTIONARY: Record<ShellKey, Record<Locale, string>> = {
  "nav.dashboard": { tr: "Yönetim Merkezi", en: "Command Center" },
  "nav.operations": { tr: "ABYS Operasyonları", en: "ABYS Operations" },
  "nav.organization": { tr: "Organizasyon", en: "Organization" },
  "nav.decisionLedger": { tr: "Karar Defteri", en: "Decision Ledger" },
  "nav.forecast": { tr: "Tahmin", en: "Forecast" },
  "nav.process": { tr: "Süreç Zekâsı", en: "Process Intelligence" },
  "nav.options": { tr: "Karar Seçenekleri", en: "Decision Options" },
  "nav.kpi": { tr: "KPI Verisi", en: "KPI Data" },
  "nav.dataQuality": { tr: "Veri Kalitesi", en: "Data Quality" },
  "nav.ask": { tr: "Ask ABYS", en: "Ask ABYS" },
  "nav.decisions": { tr: "Karar Merkezi", en: "Decision Center" },
  "nav.actions": { tr: "Aksiyonlar", en: "Actions" },
  "nav.scenarios": { tr: "Senaryo Laboratuvarı", en: "Scenario Lab" },
  "nav.memory": { tr: "Kurumsal Hafıza", en: "Institutional Memory" },
  "nav.analysis": { tr: "Analiz", en: "Analysis" },
  "nav.reports": { tr: "Raporlar", en: "Reports" },
  "nav.alerts": { tr: "Riskler ve Sinyaller", en: "Risks & Signals" },
  "nav.erpData": { tr: "ERP Verileri", en: "ERP Data" },
  "nav.profit": { tr: "Kâr Merkezi", en: "Profit Center" },
  "profit.syncFailing": { tr: "ERP'den veri alınamıyor. Son başarılı eşitleme: {time}. Neden: {error}", en: "Data cannot be read from the ERP. Last successful sync: {time}. Reason: {error}" },
  "profit.reconciled": { tr: "Son {days} günün toplamı ERP günlük toplamıyla aynı.", en: "The last {days} days match the ERP daily totals." },
  "profit.mismatch": { tr: "{days} günün {count} tanesinde ürün satışları ERP günlük toplamını tutmuyor. O günlerin rakamlarını kesin saymayın.", en: "On {count} of {days} days product sales do not match the ERP daily total. Do not rely on those days." },
  "profit.mismatch.line": { tr: "{date}: ERP {source}, ABYS {lines}", en: "{date}: ERP {source}, ABYS {lines}" },
  "profit.lastSync": { tr: "Son eşitleme: {time}.", en: "Last sync: {time}." },
  "profit.vatNote": { tr: "Tüm tutarlar ve önerilen fiyatlar KDV hariçtir.", en: "All amounts and suggested prices exclude VAT." },
  "profit.daily": { tr: "Günlük ciro (30 gün)", en: "Daily revenue (30 days)" },
  "profit.daily.hint": { tr: "Günün rakamı için sütunun üzerine gelin.", en: "Hover a column for that day's figure." },
  "profit.daily.point": { tr: "{date} · brüt kâr {profit}", en: "{date} · gross profit {profit}" },
  "profit.table": { tr: "Tablo olarak göster", en: "Show as table" },
  "profit.categories": { tr: "Kategoriler (30 gün)", en: "Categories (30 days)" },
  "profit.noCategory": { tr: "Kategorisiz", en: "No category" },
  "profit.col.date": { tr: "Gün", en: "Day" },
  "profit.col.category": { tr: "Kategori", en: "Category" },
  "profit.col.revenue": { tr: "Ciro", en: "Revenue" },
  "profit.col.share": { tr: "Pay", en: "Share" },
  "profit.col.profit": { tr: "Brüt kâr", en: "Gross profit" },
  "profit.col.margin": { tr: "Marj", en: "Margin" },
  "profit.col.change": { tr: "Önceki 30 güne göre", en: "vs previous 30 days" },
  "profit.home.attention": { tr: "Dikkat isteyen ürünler", en: "Products that need attention" },
  "profit.revenueTitle": { tr: "Ciro ve brüt kâr", en: "Revenue and gross profit" },
  "profit.col.product": { tr: "Ürün", en: "Product" },
  "profit.col.status": { tr: "Durum", en: "Status" },
  "profit.col.why": { tr: "Ne oldu", en: "What happened" },
  "profit.col.advice": { tr: "Öneri", en: "Suggestion" },
  "profit.col.impact": { tr: "Etki", en: "Impact" },
  "profit.col.units": { tr: "Adet", en: "Units" },
  "profit.why.below_cost": { tr: "Satış {price}, maliyet {cost}", en: "Sells at {price}, costs {cost}" },
  "profit.why.margin_squeeze": { tr: "Alış {before} iken {after} oldu", en: "Purchase cost rose from {before} to {after}" },
  "profit.why.stockout": { tr: "{stock} adet kaldı, {days} gün yeter", en: "{stock} left, enough for {days} days" },
  "profit.why.outOfStock": { tr: "Stokta kalmadı", en: "Out of stock" },
  "profit.why.decline": { tr: "Satış adedi {pct} düştü", en: "Units sold fell {pct}" },
  "profit.why.dead_stock": { tr: "{stock} adet, 90 günden uzun süredir satılmadı", en: "{stock} units, no sale for over 90 days" },
  "profit.advice.minPrice": { tr: "En az {price} olmalı", en: "Should be at least {price}" },
  "profit.advice.price": { tr: "Önerilen fiyat {price}", en: "Suggested price {price}" },
  "profit.advice.order": { tr: "{units} adet sipariş verin", en: "Order {units}" },
  "profit.advice.clear": { tr: "İndirimle eritilebilir", en: "Could be cleared with a discount" },
  "profit.follow.hint": { tr: "Bir ürünü takibe alırsanız ABYS sonucu sonraki satışlardan ölçer.", en: "Follow a product and ABYS measures the result from later sales." },
  "profit.showAll": { tr: "{count} ürünü göster", en: "Show {count} products" },
  "profit.subtitle": { tr: "ERP satış, stok ve alış fiyatlarından hesaplanır; yapay zekâ kullanılmaz. Bir ürünü takibe alın, ABYS sonucu satışlardan kendisi ölçsün.", en: "Calculated from ERP sales, stock and purchase prices, without AI. Follow a product and ABYS measures the result from sales." },
  "profit.home.title": { tr: "Günün özeti", en: "Today's summary" },
  "profit.home.open": { tr: "Kâr Merkezi'ni aç", en: "Open Profit Center" },
  "profit.home.clear": { tr: "Dikkat isteyen ürün görünmüyor.", en: "No product needs attention." },
  "profit.loading": { tr: "Satışlar hesaplanıyor…", en: "Calculating sales…" },
  "profit.failed": { tr: "Kâr özeti yüklenemedi.", en: "The profit summary could not be loaded." },
  "profit.retry": { tr: "Tekrar dene", en: "Try again" },
  "profit.noData": { tr: "Henüz ürün bazında satış kaydı yok. ERP bağlantısı satışları getirince bu ekran kendiliğinden dolar.", en: "There are no product sales yet. This page fills in once the ERP connection brings them." },
  "profit.noClosedDay": { tr: "Yalnızca bugünün satışı var. İlk özet yarın hazır olur.", en: "Only today's sales are available. The first summary will be ready tomorrow." },
  "profit.noProducts": { tr: "Satışlarla eşleşen ürün bağlantısı bulunamadı; adlar ve güncel alış fiyatları eksik.", en: "No product connection matches the sales, so names and current costs are missing." },
  "profit.noStock": { tr: "Satışlarla eşleşen stok bağlantısı bulunamadı; biten ve satılmayan ürünler hesaplanamıyor.", en: "No stock connection matches the sales, so low and dead stock cannot be calculated." },
  "profit.stale": { tr: "Son satış kaydı {days} gün öncesine ait ({date}). ERP bağlantısını kontrol edin.", en: "The latest sale is {days} days old ({date}). Check the ERP connection." },
  "profit.coverage": { tr: "Kâr, cironun maliyeti bilinen %{pct} kısmından hesaplandı.", en: "Profit covers the {pct}% of revenue with a known cost." },
  "profit.period.day": { tr: "Son gün", en: "Last day" },
  "profit.period.week": { tr: "Son 7 gün", en: "Last 7 days" },
  "profit.period.month": { tr: "Son 30 gün", en: "Last 30 days" },
  "profit.period.today": { tr: "Bugün şu ana kadar: {amount}", en: "Today so far: {amount}" },
  "profit.vs.day": { tr: "aynı gün ortalamasına göre", en: "vs same weekday average" },
  "profit.vs.period": { tr: "önceki döneme göre", en: "vs previous period" },
  "profit.revenue": { tr: "ciro", en: "revenue" },
  "profit.gross": { tr: "Brüt kâr {amount} · marj %{margin}", en: "Gross profit {amount} · margin {margin}%" },
  "profit.confidence.medium": { tr: "Güven orta", en: "Medium confidence" },
  "profit.confidence.low": { tr: "Güven düşük", en: "Low confidence" },
  "profit.doubt.stock_record": { tr: "ERP stok kaydı eksi", en: "ERP stock is negative" },
  "profit.doubt.few_sales": { tr: "10 adetten az satış", en: "fewer than 10 units sold" },
  "profit.doubt.partial_cost": { tr: "satışın bir kısmında maliyet yok", en: "cost missing for part of sales" },
  "profit.doubt.short_history": { tr: "28 günden az geçmiş", en: "less than 28 days of history" },
  "profit.doubt.old_data": { tr: "veri güncel değil", en: "data is not current" },
  "profit.kind.below_cost": { tr: "Zararına satılan", en: "Sold below cost" },
  "profit.kind.margin_squeeze": { tr: "Zammı yansımayan", en: "Cost rise not passed on" },
  "profit.kind.stockout": { tr: "Bitmek üzere", en: "Running out" },
  "profit.kind.decline": { tr: "Satışı düşen", en: "Sales falling" },
  "profit.kind.dead_stock": { tr: "Rafta bekleyen", en: "Dead stock" },
  "profit.total.below_cost": { tr: "30 günde kayıp", en: "lost in 30 days" },
  "profit.total.margin_squeeze": { tr: "aylık eriyen kâr", en: "monthly profit erosion" },
  "profit.total.stockout": { tr: "14 günde kaçabilecek kâr", en: "profit at risk in 14 days" },
  "profit.total.decline": { tr: "30 günde azalan kâr", en: "less profit in 30 days" },
  "profit.total.dead_stock": { tr: "bağlı para", en: "tied up" },
  "profit.empty": { tr: "Bu başlıkta ürün yok.", en: "No products here." },
  "profit.shown": { tr: "En etkili {shown} ürün gösteriliyor (toplam {total}).", en: "Showing the {shown} largest of {total}." },
  "profit.suspect": { tr: "ERP'de stok eksi görünüyor: sayım gerekebilir.", en: "ERP shows negative stock: a count may be needed." },
  "profit.cause.out_of_stock": { tr: "Olası neden: stokta yok.", en: "Likely cause: out of stock." },
  "profit.cause.price_up": { tr: "Aynı dönemde satış fiyatı arttı.", en: "The price rose in the same period." },
  "profit.follow": { tr: "Takibe al", en: "Follow" },
  "profit.following": { tr: "Takipte", en: "Following" },
  "profit.followFailed": { tr: "Takip kaydedilemedi.", en: "The follow-up could not be saved." },
  "profit.csv": { tr: "Listeyi indir (Excel)", en: "Download list (Excel)" },
  "profit.copy": { tr: "Özeti kopyala", en: "Copy summary" },
  "profit.copied": { tr: "Kopyalandı", en: "Copied" },
  "profit.copyFailed": { tr: "Kopyalanamadı", en: "Could not copy" },
  "profit.top": { tr: "En çok ciro yapanlar (30 gün)", en: "Top revenue (30 days)" },
  "profit.top.line": { tr: "{units} adet · kâr {profit}", en: "{units} units · profit {profit}" },
  "profit.follow.title": { tr: "Takip ettiklerim", en: "My follow-ups" },
  "profit.follow.intro": { tr: "Takibe aldığınız günden sonraki satışlar, öncesindeki 30 günle karşılaştırılır. Mevsim ve kampanya etkisi ayrıştırılmaz; fark tek başına sebep kanıtı değildir.", en: "Sales after you started following are compared with the 30 days before. Season and promotions are not separated, so a difference alone does not prove the cause." },
  "profit.follow.empty": { tr: "Henüz takip yok. Aşağıdaki bir üründe “Takibe al”a basın.", en: "No follow-ups yet. Press “Follow” on a product below." },
  "profit.follow.waiting": { tr: "Ölçüm için 7 gün gerekiyor ({days}/7).", en: "Measuring needs 7 days ({days}/7)." },
  "profit.follow.unmeasurable": { tr: "Şu anki kayıtlarla ölçülemiyor.", en: "Cannot be measured with the current records." },
  "profit.follow.gain": { tr: "{days} günde brüt kâr farkı: {amount}", en: "Gross profit difference over {days} days: {amount}" },
  "profit.follow.released": { tr: "{days} günde serbest kalan para: {amount}", en: "Money released over {days} days: {amount}" },
  "profit.follow.price": { tr: "Ortalama fiyat {before} → {after}", en: "Average price {before} → {after}" },
  "profit.follow.resolved": { tr: "Sorun artık görünmüyor", en: "No longer an issue" },
  "profit.follow.close": { tr: "Takibi bitir", en: "Stop following" },
  "profit.follow.closed": { tr: "Bitti", en: "Closed" },
  "profit.follow.sum": { tr: "Ölçülen toplam: {amount}", en: "Measured total: {amount}" },
  "profit.follow.started": { tr: "{date} · {name}", en: "{date} · {name}" },
  "api.businessPulse.findingGone": { tr: "Bu bulgu artık güncel değil; sayfayı yenileyin.", en: "This finding is no longer current; refresh the page." },
  "api.businessPulse.followupMissing": { tr: "Açık takip bulunamadı.", en: "No open follow-up was found." },
  "audit.type.insight_followup_created": { tr: "Bulgu takibe alındı", en: "Finding followed" },
  "audit.type.insight_followup_closed": { tr: "Bulgu takibi kapatıldı", en: "Follow-up closed" },
  "priorities.kind.business_finding": { tr: "Kâr", en: "Profit" },
  "priorities.sum.findings": { tr: "Kâr", en: "Profit" },
  "priorities.rule.findings": { tr: "Kâr Merkezi'ndeki en etkili 3 ürün: zararına satış 55, bitmek üzere 45, zammı yansımayan 40, satışı düşen 25, rafta bekleyen 20 puan; etkinin aylık ciroya oranı kadar (en çok 20) eklenir.", en: "The 3 largest Profit Center items: below cost 55, running out 45, cost rise not passed on 40, falling sales 25, dead stock 20 points, plus impact as a share of monthly revenue (up to 20)." },
  "priorities.factor.finding_below_cost": { tr: "zararına satış", en: "sold below cost" },
  "priorities.factor.finding_stockout": { tr: "bitmek üzere", en: "running out" },
  "priorities.factor.finding_margin_squeeze": { tr: "zam yansımamış", en: "cost rise not passed on" },
  "priorities.factor.finding_decline": { tr: "satış düşüyor", en: "sales falling" },
  "priorities.factor.finding_dead_stock": { tr: "rafta bekliyor", en: "dead stock" },
  "priorities.factor.finding_impact": { tr: "aylık cironun ‰{value}'i", en: "{value}‰ of monthly revenue" },
  "priorities.infoSignals": { tr: "Ayrıca {count} bilgi düzeyinde sinyal var; eşik tanımlı olmadığı için puanlanmaz. Alarmlar'da görün →", en: "There are also {count} information-level signals, not scored because no threshold is set. See Alerts →" },
  "risk.emptyInfo": { tr: "Risk sayılan sinyal yok. {count} bilgi düzeyinde sapma var; KPI'a hedef ve eşik tanımlayınca riske dönüşebilir. Alarmlar'da görün →", en: "No signal counts as a risk. There are {count} information-level deviations, which can become risks once the KPI has a target and threshold. See Alerts →" },
  "ask.example.topProducts": { tr: "En çok satan 5 ürün hangisi?", en: "What are the top 5 selling products?" },
  "ask.example.lastMonth": { tr: "Geçen ay cirom ne kadar?", en: "What was my revenue last month?" },
  "ask.example.losing": { tr: "Hangi ürünlerde para kaybediyorum?", en: "Which products are losing money?" },
  "ask.example.runningOut": { tr: "Hangi ürünlerin stoğu bitiyor?", en: "Which products are running out of stock?" },
  "nav.group.decide": { tr: "Karar ve Analiz", en: "Decisions & Analysis" },
  "nav.group.monitor": { tr: "Raporlar ve İzleme", en: "Reports & Monitoring" },
  "nav.group.data": { tr: "Veri ve Bağlantılar", en: "Data & Connections" },
  "nav.group.admin": { tr: "Kurum ve Yönetim", en: "Organization & Admin" },
  "nav.quick": { tr: "Hızlı erişim", en: "Quick access" },
  "erpData.from": { tr: "Başlangıç", en: "From" },
  "erpData.to": { tr: "Bitiş", en: "To" },
  "erpData.apply": { tr: "Göster", en: "Show" },
  "erpData.exporting": { tr: "Dosya hazırlanıyor…", en: "Preparing the file…" },
  "erpData.productName": { tr: "Ürün adı", en: "Product name" },
  "api.sourceRecords.tooMany": { tr: "{count} kayıt tek dosya için çok fazla (en fazla {max}). Tarih aralığını daraltın.", en: "{count} records are too many for one file (at most {max}). Narrow the date range." },
  "audit.type.erp12_source_verified": { tr: "ERP12 veritabanı doğrulandı", en: "ERP12 database verified" },
  "audit.type.sales_report_exported": { tr: "Satış raporu dışa aktarıldı", en: "Sales report exported" },
  "api.salesReport.invalidParams": { tr: "Geçersiz tarih aralığı (en fazla 400 gün).", en: "Invalid date range (at most 400 days)." },
  "api.salesReport.liveUnavailable": { tr: "Karşılaştırma yalnızca ERP12 bağlantısı kuruluyken yapılabilir.", en: "Comparison needs a working ERP12 connection." },
  "api.salesReport.liveTooSoon": { tr: "ERP12'yi yormamak için dakikada bir karşılaştırma yapılır. Biraz sonra yeniden deneyin.", en: "To spare ERP12, one comparison a minute is allowed. Try again shortly." },
  "api.salesReport.liveFailed": { tr: "ERP12 şu anda okunamadı. Bağlantıyı kontrol edip yeniden deneyin.", en: "ERP12 could not be read. Check the connection and try again." },
  "salesReport.title": { tr: "Satış raporu", en: "Sales report" },
  "salesReport.range": { tr: "Tarih aralığı", en: "Date range" },
  "salesReport.from": { tr: "Başlangıç", en: "From" },
  "salesReport.to": { tr: "Bitiş", en: "To" },
  "salesReport.group": { tr: "Dönem", en: "Group by" },
  "salesReport.group.day": { tr: "Günlük", en: "Daily" },
  "salesReport.group.week": { tr: "Haftalık", en: "Weekly" },
  "salesReport.group.month": { tr: "Aylık", en: "Monthly" },
  "salesReport.preset.week": { tr: "Son 7 gün", en: "Last 7 days" },
  "salesReport.preset.month": { tr: "Bu ay", en: "This month" },
  "salesReport.preset.lastMonth": { tr: "Geçen ay", en: "Last month" },
  "salesReport.preset.quarter": { tr: "Son 90 gün", en: "Last 90 days" },
  "salesReport.period": { tr: "Dönem", en: "Period" },
  "salesReport.gross": { tr: "Brüt satış", en: "Gross sales" },
  "salesReport.returns": { tr: "İade", en: "Returns" },
  "salesReport.net": { tr: "Net satış", en: "Net sales" },
  "salesReport.cost": { tr: "Satılan malın maliyeti", en: "Cost of goods sold" },
  "salesReport.costCoverage": { tr: "Maliyeti bilinen satış (%)", en: "Sales with known cost (%)" },
  "salesReport.grossProfit": { tr: "Brüt kâr", en: "Gross profit" },
  "salesReport.margin": { tr: "Brüt marj", en: "Gross margin" },
  "salesReport.netProfit": { tr: "Net kâr", en: "Net profit" },
  "salesReport.netProfitMissing": { tr: "Hesaplanmadı: kira, maaş gibi giderler bağlı değil.", en: "Not calculated: expenses such as rent and wages are not connected." },
  "salesReport.receipts": { tr: "Fiş sayısı", en: "Receipts" },
  "salesReport.previous": { tr: "Önceki eşit dönem", en: "Previous equal period" },
  "salesReport.change": { tr: "Değişim (%)", en: "Change (%)" },
  "salesReport.vsPreviousClosed": { tr: "önceki eşit döneme göre (bugün hariç)", en: "vs previous equal period (excluding today)" },
  "salesReport.vsPrevious": { tr: "önceki eşit döneme göre", en: "vs previous equal period" },
  "salesReport.unknown": { tr: "bilinmiyor", en: "unknown" },
  "salesReport.noSplit": { tr: "{days} günde brüt/iade ayrımı yok.", en: "No gross/returns split for {days} days." },
  "salesReport.coverage": { tr: "Satışın %{pct} kadarında maliyet biliniyor.", en: "Cost is known for {pct}% of sales." },
  "salesReport.emptyDays": { tr: "{days} günde satış kaydı yok.", en: "{days} days have no sales records." },
  "salesReport.daysWithoutSales": { tr: "Satış kaydı olmayan gün", en: "Days without sales records" },
  "salesReport.reconciliation": { tr: "ERP günlük toplamıyla aynı olan gün", en: "Days matching the ERP daily total" },
  "salesReport.reconciled": { tr: "{days} günün toplamı ERP günlük toplamıyla aynı.", en: "{days} days match the ERP daily totals." },
  "salesReport.loading": { tr: "Rapor hazırlanıyor…", en: "Preparing the report…" },
  "salesReport.failed": { tr: "Rapor hazırlanamadı.", en: "The report could not be prepared." },
  "salesReport.showAll": { tr: "Tüm satırları göster", en: "Show all rows" },
  "salesReport.excel": { tr: "Excel olarak indir", en: "Download as Excel" },
  "salesReport.compare": { tr: "ERP12 ile karşılaştır", en: "Compare with ERP12" },
  "salesReport.comparing": { tr: "ERP12 okunuyor…", en: "Reading ERP12…" },
  "salesReport.live.same": { tr: "ERP12 şimdi okundu: {days} günün tamamı aynı, toplam {amount}.", en: "ERP12 read just now: all {days} days match, total {amount}." },
  "salesReport.live.different": { tr: "{days} günün {count} tanesi farklı. ERP12: {erp}, ABYS: {abys}. Bugünün yeni satışları bir sonraki eşitlemede gelir.", en: "{count} of {days} days differ. ERP12: {erp}, ABYS: {abys}. New sales from today arrive with the next sync." },
  "salesReport.live.detail": { tr: "ERP12'de {receipts} geçerli, {cancelled} iptal edilmiş fiş var; iptaller toplama girmez.", en: "ERP12 has {receipts} valid and {cancelled} cancelled receipts; cancelled ones are not counted." },
  "salesReport.live.withoutProduct": { tr: "Stok kartı olmayan satırlar ({amount}) ürün raporlarına girmez.", en: "Lines without a stock card ({amount}) are not in product reports." },
  "salesReport.sheet.summary": { tr: "Özet", en: "Summary" },
  "salesReport.sheet.periods": { tr: "Dönemler", en: "Periods" },
  "salesReport.sheet.categories": { tr: "Kategoriler", en: "Categories" },
  "salesReport.sheet.products": { tr: "Ürünler", en: "Products" },
  "audit.type.source_records_exported": { tr: "Kaynak kayıtları dışa aktarıldı", en: "Source records exported" },
  "erpData.subtitle": { tr: "ERP ve diğer bağlantılardan alınan kayıtlar, işlenmeden önceki halleriyle. Salt okunurdur; kayıtlar değiştirilmez.", en: "Records received from your ERP and other connections, before any processing. Read-only; records are never changed." },
  "erpData.source": { tr: "Kaynak", en: "Source" },
  "erpData.type": { tr: "Kayıt türü", en: "Record type" },
  "erpData.search": { tr: "Kayıtlarda ara", en: "Search records" },
  "erpData.searchPlaceholder": { tr: "ürün adı, kod, tarih…", en: "product name, code, date…" },
  "erpData.loading": { tr: "Kayıtlar yükleniyor…", en: "Loading records…" },
  "erpData.failed": { tr: "Kayıtlar yüklenemedi.", en: "Records could not be loaded." },
  "erpData.empty": { tr: "Henüz bağlı bir kaynaktan kayıt alınmadı. ERP bağlantısı kurulduktan sonra kayıtlar burada görünür.", en: "No records have been received from a connected source yet. They appear here once the ERP connection is set up." },
  "erpData.noMatch": { tr: "Aramaya uyan kayıt yok.", en: "No records match the search." },
  "erpData.count": { tr: "{count} kayıt", en: "{count} records" },
  "erpData.lastSync": { tr: "son alım {date}", en: "last received {date}" },
  "erpData.id": { tr: "Kaynak kimliği", en: "Source ID" },
  "erpData.updated": { tr: "Kaynakta güncellenme", en: "Updated at source" },
  "erpData.received": { tr: "Alınma", en: "Received" },
  "erpData.prev": { tr: "Önceki", en: "Previous" },
  "erpData.next": { tr: "Sonraki", en: "Next" },
  "erpData.page": { tr: "{from}–{to}. kayıtlar", en: "Records {from}–{to}" },
  "erpData.csv": { tr: "Tümünü indir (Excel)", en: "Download all (Excel)" },
  "erpData.entity.product": { tr: "Ürünler", en: "Products" },
  "erpData.entity.inventory": { tr: "Stok", en: "Inventory" },
  "erpData.entity.order_line": { tr: "Satış satırları", en: "Sales lines" },
  "erpData.entity.order": { tr: "Siparişler", en: "Orders" },
  "erpData.entity.measurement": { tr: "Günlük özetler", en: "Daily summaries" },
  "erpData.entity.customer": { tr: "Müşteriler", en: "Customers" },
  "erpData.entity.supplier": { tr: "Tedarikçiler", en: "Suppliers" },
  "erpData.entity.invoice": { tr: "Faturalar", en: "Invoices" },
  "erpData.entity.payment": { tr: "Ödemeler", en: "Payments" },
  "erpData.entity.cash_movement": { tr: "Kasa hareketleri", en: "Cash movements" },
  "erpData.entity.price_history": { tr: "Fiyat geçmişi", en: "Price history" },
  "erpData.field.name": { tr: "Ad", en: "Name" },
  "erpData.field.sku": { tr: "Stok kodu", en: "SKU" },
  "erpData.field.productId": { tr: "Ürün", en: "Product" },
  "erpData.field.category": { tr: "Kategori", en: "Category" },
  "erpData.field.order_date": { tr: "Tarih", en: "Date" },
  "erpData.field.observed_at": { tr: "Tarih", en: "Date" },
  "erpData.field.quantity": { tr: "Miktar", en: "Quantity" },
  "erpData.field.unit_cost": { tr: "Birim maliyet", en: "Unit cost" },
  "erpData.field.line_amount": { tr: "Tutar", en: "Amount" },
  "erpData.field.currency": { tr: "Para birimi", en: "Currency" },
  "erpData.field.gross_sales": { tr: "Brüt satış (iade öncesi)", en: "Gross sales (before returns)" },
  "erpData.field.returns_total": { tr: "İade tutarı", en: "Returns" },
  "erpData.field.net_sales": { tr: "Net satış", en: "Net sales" },
  "erpData.field.cogs": { tr: "Satış maliyeti", en: "Cost of sales" },
  "erpData.field.units_sold": { tr: "Satılan adet", en: "Units sold" },
  "erpData.field.returned_units": { tr: "İade adedi", en: "Returned units" },
  "erpData.field.transactions": { tr: "Fiş sayısı", en: "Receipts" },
  "erpData.field.metric": { tr: "Ölçü", en: "Metric" },
  "erpData.field.value": { tr: "Değer", en: "Value" },
  "erpData.field.price": { tr: "Fiyat", en: "Price" },
  "erpData.field.customerId": { tr: "Müşteri", en: "Customer" },
  "erpData.field.email": { tr: "E-posta", en: "Email" },
  "api.sourceRecords.invalidParams": { tr: "Geçersiz kayıt sorgusu.", en: "Invalid record query." },
  "api.sourceRecords.unknownSource": { tr: "Kaynak bulunamadı.", en: "Source not found." },
  "risk.nav": { tr: "Risk Merkezi", en: "Risk Center" },
  "risk.subtitle": { tr: "Açık sinyaller önceliklendirilmiş sırayla; her skorun izi açılabilir.", en: "Open signals in prioritized order; every score can be traced." },
  "risk.loading": { tr: "Risk sıralaması yükleniyor…", en: "Loading risk ranking…" },
  "risk.error": { tr: "Risk sıralaması yüklenemedi.", en: "Risk ranking could not be loaded." },
  "risk.forbidden": { tr: "Bu sayfayı görüntüleme izniniz yok.", en: "You do not have permission to view this page." },
  "risk.emptyTitle": { tr: "Açık risk sinyali yok", en: "No open risk signals" },
  "risk.emptyBody": { tr: "Sıralanacak açık sinyal bulunmuyor. Veri yükleyerek izlemeyi başlatın.", en: "There are no open signals to rank. Upload data to start monitoring." },
  "risk.emptyUpload": { tr: "Veri yükle (KPI)", en: "Upload data (KPI)" },
  "risk.areas": { tr: "Alan skorları", en: "Area scores" },
  "risk.areaKpis": { tr: "{count} KPI", en: "KPIs: {count}" },
  "risk.ranked": { tr: "Önceliklendirilmiş riskler", en: "Prioritized risks" },
  "risk.shownOf": { tr: "{shown} / {total} gösteriliyor", en: "Showing {shown} of {total}" },
  "risk.score": { tr: "Skor", en: "Score" },
  "risk.confidence": { tr: "Güven %{value}", en: "Confidence {value}%" },
  "risk.daysToBreach": { tr: "Eşik aşımına ~{days} gün", en: "~{days} days to breach" },
  "risk.horizon": { tr: "Ufuk {days} gün", en: "Horizon {days} days" },
  "risk.interval": { tr: "p10–p90 aralığı: {p10}–{p90}", en: "p10–p90 range: {p10}–{p90}" },
  "risk.backtest": { tr: "geriye dönük hata (MAE): {mae}, {points} nokta", en: "backtest error (MAE): {mae}, {points} points" },
  "risk.kind.threshold": { tr: "Eşik", en: "Threshold" },
  "risk.kind.trend": { tr: "Trend", en: "Trend" },
  "risk.kind.anomaly": { tr: "Anomali", en: "Anomaly" },
  "risk.kind.forecast_breach": { tr: "Tahmin aşımı", en: "Forecast breach" },
  "risk.kind.kpi_anomaly": { tr: "KPI anomalisi", en: "KPI anomaly" },
  "risk.expand": { tr: "Kanıtı aç", en: "Show evidence" },
  "risk.collapse": { tr: "Kanıtı kapat", en: "Hide evidence" },
  "risk.signals": { tr: "Sinyaller", en: "Signals" },
  "risk.evidence": { tr: "Kanıt referansları", en: "Evidence references" },
  "risk.openSignals": { tr: "Sinyallere git", en: "Open signals" },
  "risk.openCase": { tr: "Karar izini aç", en: "Open decision trace" },
  "risk.dataset": { tr: "Veri seti", en: "Dataset" },
  "risk.observation": { tr: "Gözlem", en: "Observation" },
  "risk.noCase": { tr: "Bağlı karar vakası yok", en: "No linked decision case" },
  "risk.limits": { tr: "Sınırlar", en: "Limits" },
  "risk.limit.ordering": {
    tr: "Skor önceliklendirme sırasıdır; olasılık veya tahmin doğruluğu değildir.",
    en: "The score is a priority order, not a probability or forecast accuracy.",
  },
  "risk.limit.causal": {
    tr: "Eşik, trend, anomali ve tahmin sinyalleri nedensellik kanıtı değildir.",
    en: "Threshold, trend, anomaly and forecast signals are not evidence of causation.",
  },
  "risk.explanation": {
    tr: "skor {score} = 100 × önem {severity} × güven {confidence} × yakınlık {imminence} × etki {impact} ({kind}); {count} sinyalin en yükseği.",
    en: "score {score} = 100 × severity {severity} × confidence {confidence} × imminence {imminence} × impact {impact} ({kind}); highest of {count} signals.",
  },
  "risk.explanationSingle": {
    tr: "skor {score} = 100 × önem {severity} × güven {confidence} × yakınlık {imminence} × etki {impact} ({kind}); tek sinyal.",
    en: "score {score} = 100 × severity {severity} × confidence {confidence} × imminence {imminence} × impact {impact} ({kind}); single signal.",
  },
  "risk.area.general": { tr: "Genel", en: "General" },
  "risk.engine": { tr: "Motor sürümü {version}", en: "Engine version {version}" },
  "risk.topItems": { tr: "Öncelikli riskler", en: "Top risks" },
  "risk.viewAll": { tr: "Risk Merkezi →", en: "Risk Center →" },
  "risk.emptyShort": { tr: "Açık risk sinyali yok.", en: "No open risk signals." },
  "nav.integrations": { tr: "Veri Kaynakları", en: "Data Sources" },
  "nav.connectors": { tr: "Sistem Bağlantıları", en: "Connectors" },
  "nav.externalSources": { tr: "Küresel Sektör İstihbaratı", en: "Global Industry Intelligence" },
  "dash.external.title": { tr: "Dış gelişmeler", en: "External developments" },
  "dash.external.empty": { tr: "Henüz dış gelişme yok. Dış kaynaklar kapalı olabilir; ABYS iç verilerinizle çalışmaya devam eder.", en: "No external developments yet. External sources may be off; ABYS keeps working on your internal data." },
  "dash.external.open": { tr: "Kaynakları ve ayarları aç", en: "Open sources and settings" },
  "dash.external.disclaimer": { tr: "Bağlam bilgisidir: doğrulanmamış olabilir ve sayısal tahminlere dahil edilmez.", en: "Context only: may be unverified and is not included in numeric forecasts." },
  "nav.discovery": { tr: "İş Keşfi", en: "Business Discovery" },
  "nav.advisors": { tr: "Danışman Analitiği", en: "Advisor Analytics" },
  "nav.audit": { tr: "Denetim Günlüğü", en: "Audit Log" },
  "nav.settings": { tr: "Ayarlar", en: "Settings" },
  "shell.session": { tr: "Kurumsal oturum", en: "Enterprise session" },
  "shell.logout": { tr: "Çıkış yap", en: "Sign out" },
  "shell.language": { tr: "Dil", en: "Language" },
  "shell.darkTheme": { tr: "Koyu tema", en: "Dark theme" },
  "shell.navigation": { tr: "Gezinme", en: "Navigation" },
  "shell.user": { tr: "Kullanıcı", en: "User" },
  "login.title": { tr: "Kurumsal", en: "Enterprise" },
  "login.accent": { tr: "giriş.", en: "sign-in." },
  "login.subtitle": {
    tr: "Yetkileriniz rolünüze göre sunucuda uygulanır.",
    en: "Permissions are enforced server-side according to your role.",
  },
  "login.email": { tr: "E-posta", en: "Email" },
  "login.password": { tr: "Parola", en: "Password" },
  "login.submit": { tr: "Giriş yap →", en: "Sign in →" },
  "login.submitting": { tr: "Giriş yapılıyor…", en: "Signing in…" },
  "login.forgot": {
    tr: "Parolanızı unuttuysanız kurum yöneticinize başvurun.",
    en: "If you forgot your password, contact your organization administrator.",
  },
  "login.sso": { tr: "Kurumsal hesapla giriş →", en: "Sign in with enterprise account →" },
  "login.showPassword": { tr: "Parolayı göster", en: "Show password" },
  "login.hidePassword": { tr: "Parolayı gizle", en: "Hide password" },
  "login.brandKicker": {
    tr: "Kurumsal karar katmanı",
    en: "Enterprise decision layer",
  },
  "login.brandHeadline": {
    tr: "Sinyalleri netliğe çevirin.",
    en: "Turn signals into clarity.",
  },
  "login.brandBody": {
    tr: "Risk, fırsat ve karar akışını tek, kanıtlı bir çalışma alanında görün.",
    en: "See risk, opportunity, and decision flow in one evidence-backed workspace.",
  },
  "login.point1": {
    tr: "Kanıtlı risk ve fırsat sinyalleri",
    en: "Evidence-backed risk and opportunity signals",
  },
  "login.point2": {
    tr: "Rolünüze göre şekillenen karar akışı",
    en: "A decision flow shaped around your role",
  },
  "login.point3": {
    tr: "Denetlenebilir kurumsal hafıza",
    en: "Auditable institutional memory",
  },
  "login.formKicker": { tr: "Güvenli erişim", en: "Secure access" },
  "login.secureSession": {
    tr: "Sunucu tarafı oturum · 12 saat",
    en: "Server-side session · 12 hours",
  },
  "login.error.invalid": {
    tr: "E-posta ya da parola hatalı.",
    en: "Incorrect email or password.",
  },
  "login.error.emailRequired": {
    tr: "E-posta ve parola gerekli.",
    en: "Email and password are required.",
  },
  "login.error.tooMany": {
    tr: "Çok fazla giriş denemesi.",
    en: "Too many sign-in attempts.",
  },
  "login.error.network": {
    tr: "ABYS yerel hizmetine ulaşılamadı. Uygulamayı kapatıp yeniden açın.",
    en: "Could not reach the ABYS local service. Restart the app and try again.",
  },
  "login.error.server": {
    tr: "Sunucu giriş isteğini işleyemedi. Lütfen tekrar deneyin.",
    en: "The server could not process the sign-in request. Please try again.",
  },
  "login.error.ssoNotConfigured": {
    tr: "Kurumsal giriş (SSO) yapılandırılmamış.",
    en: "Enterprise sign-in (SSO) is not configured.",
  },
  "login.error.ssoState": {
    tr: "Oturum durumu eşleşmedi; giriş iptal edildi. Lütfen tekrar deneyin.",
    en: "The sign-in session did not match; sign-in was cancelled. Please try again.",
  },
  "login.error.ssoProvider": {
    tr: "Kimlik sağlayıcı girişi reddetti. Lütfen tekrar deneyin.",
    en: "The identity provider rejected the sign-in. Please try again.",
  },
  "login.error.ssoCode": {
    tr: "Giriş kodu alınamadı. Lütfen tekrar deneyin.",
    en: "No sign-in code was received. Please try again.",
  },
  "login.error.ssoDiscovery": {
    tr: "SSO yapılandırması alınamadı. Yöneticinize başvurun.",
    en: "The SSO configuration could not be loaded. Contact your administrator.",
  },
  "login.error.ssoExchange": {
    tr: "SSO girişi tamamlanamadı. Lütfen tekrar deneyin.",
    en: "SSO sign-in could not be completed. Please try again.",
  },
  "login.error.ssoVerify": {
    tr: "Kimlik doğrulaması başarısız. Lütfen tekrar deneyin.",
    en: "Identity verification failed. Please try again.",
  },
  "login.error.ssoUnknownUser": {
    tr: "Bu e-posta ABYS'de tanımlı değil; yöneticinize başvurun.",
    en: "This email is not registered in ABYS; contact your administrator.",
  },
  "api.auth.sessionRequired": { tr: "Oturum gerekli.", en: "Sign-in required." },
  "decisions.mineFilter": { tr: "Bana atananlar ({count})", en: "Assigned to me ({count})" },
  "decisions.mineEmpty": { tr: "Size atanmış açık vaka yok.", en: "No open cases are assigned to you." },
  "decisions.ownerMe": { tr: "Karar sahibi: siz", en: "Decision owner: you" },
  "decisions.ownerName": { tr: "Karar sahibi: {name}", en: "Decision owner: {name}" },
  "decisions.ownerDecideBy": { tr: "son tarih {date}", en: "decide by {date}" },
  "priorities.kind.action_blocked": { tr: "Engellenmiş aksiyon", en: "Blocked action" },
  "priorities.factor.action_blocked": { tr: "Engellendi", en: "Blocked" },
  "priorities.factor.blocked_days": { tr: "{value} gündür engelli", en: "Blocked {value} days" },
  "priorities.rule.blocked": { tr: "Engellenmiş aksiyon: açık engel +40 + engelli gün (en fazla 15); vadesi geçmiş/yaklaşan aksiyonda bu puanlar vade puanına eklenir.", en: "Blocked action: open blocker +40 + days blocked (max 15); for overdue or due-soon actions these points are added to the due-date points." },
  "api.err.actionNotFound": { tr: "Aksiyon bulunamadı.", en: "Action not found." },
  "api.err.blockerActionNotActive": { tr: "Yalnızca açık veya yürütülen aksiyonlar için engel bildirilebilir.", en: "A blocker can only be raised for open or in-progress actions." },
  "api.err.blockerAlreadyOpen": { tr: "Bu aksiyonun zaten açık bir engeli var; önce onu çözün.", en: "This action already has an open blocker; resolve it first." },
  "api.err.blockerNotOpen": { tr: "Bu aksiyonun açık bir engeli yok.", en: "This action has no open blocker." },
  "blocker.raise": { tr: "Engel bildir", en: "Report a blocker" },
  "blocker.reason": { tr: "Ne ilerlemeyi durduruyor?", en: "What is stopping progress?" },
  "blocker.needs": { tr: "Çözmek için ne/kim gerekli? (isteğe bağlı)", en: "What or who is needed to resolve it? (optional)" },
  "blocker.submit": { tr: "Engeli kaydet", en: "Save blocker" },
  "blocker.cancel": { tr: "Vazgeç", en: "Cancel" },
  "blocker.saving": { tr: "Kaydediliyor…", en: "Saving\u2026" },
  "blocker.blocked": { tr: "Engellendi · {days} gündür", en: "Blocked \u00b7 {days} days" },
  "blocker.reasonLabel": { tr: "Neden:", en: "Reason:" },
  "blocker.needsLabel": { tr: "Gerekli:", en: "Needed:" },
  "blocker.raisedBy": { tr: "Bildiren: {name} · {date}", en: "Reported by {name} \u00b7 {date}" },
  "blocker.resolution": { tr: "Nasıl çözüldü?", en: "How was it resolved?" },
  "blocker.resolve": { tr: "Engeli kaldır", en: "Resolve blocker" },
  "blocker.filter": { tr: "Engelli", en: "Blocked" },
  "blocker.failed": { tr: "İşlem başarısız (HTTP {status}).", en: "Request failed (HTTP {status})." },
  "blocker.network": { tr: "Bağlantı hatası; tekrar deneyin.", en: "Connection error; please try again." },
  "priorities.scaled": { tr: "Ham toplam {raw}; faktörler 100 üst sınırına orantılı ölçeklendi (toplam {score}).", en: "Raw total {raw}; factors were scaled proportionally to the 100 cap (total {score})." },
  "api.err.caseNotFound": { tr: "Vaka bulunamadı.", en: "Case not found." },
  "api.err.caseNotOpen": { tr: "Yalnızca açık vakalara karar sahibi atanabilir.", en: "An owner can only be assigned to open cases." },
  "api.err.invalidAssignee": { tr: "Karar sahibi, kurumunuzda karar verme yetkisi olan aktif bir kullanıcı olmalı.", en: "The owner must be an active user in your organization with permission to decide." },
  "api.err.decideByNeedsAssignee": { tr: "Son tarih için önce bir karar sahibi seçin.", en: "Choose an owner before setting a deadline." },
  "api.err.decideByInvalid": { tr: "Karar son tarihi geçerli bir gün olmalı (YYYY-AA-GG).", en: "The decision deadline must be a valid day (YYYY-MM-DD)." },
  "api.err.decideByPast": { tr: "Karar son tarihi geçmişte olamaz.", en: "The decision deadline cannot be in the past." },
  "api.err.decideByTooFar": { tr: "Karar son tarihi en fazla 5 yıl ileride olabilir.", en: "The decision deadline can be at most 5 years ahead." },
  "assignment.title": { tr: "Karar sahibi", en: "Decision owner" },
  "assignment.loading": { tr: "Karar sahibi yükleniyor…", en: "Loading decision owner\u2026" },
  "assignment.owner": { tr: "Karar sahibi: {name}", en: "Owner: {name}" },
  "assignment.you": { tr: "Size atandı", en: "Assigned to you" },
  "assignment.decideBy": { tr: "Son tarih: {date}", en: "Decide by: {date}" },
  "assignment.assignedBy": { tr: "Atayan: {name}", en: "Assigned by {name}" },
  "assignment.none": { tr: "Bu vakaya henüz karar sahibi atanmadı.", en: "No decision owner has been assigned to this case yet." },
  "assignment.closed": { tr: "Vaka kapandı; karar sahibi atanmaz.", en: "The case is closed; no owner is assigned." },
  "assignment.assignee": { tr: "Karar sahibi", en: "Owner" },
  "assignment.nobody": { tr: "Atanmamış", en: "Unassigned" },
  "assignment.deadline": { tr: "Karar son tarihi (isteğe bağlı)", en: "Decide by (optional)" },
  "assignment.save": { tr: "Kaydet", en: "Save" },
  "assignment.saving": { tr: "Kaydediliyor…", en: "Saving\u2026" },
  "assignment.saved": { tr: "Karar sahibi kaydedildi.", en: "Decision owner saved." },
  "assignment.cleared": { tr: "Karar sahibi kaldırıldı.", en: "Decision owner removed." },
  "assignment.unchanged": { tr: "Değişiklik yok.", en: "No change." },
  "assignment.readOnly": { tr: "Karar sahibi atamak için karar kaydetme yetkisi gerekir.", en: "Assigning an owner requires permission to record decisions." },
  "assignment.failed": { tr: "İşlem başarısız (HTTP {status}).", en: "Request failed (HTTP {status})." },
  "assignment.network": { tr: "Bağlantı hatası; tekrar deneyin.", en: "Connection error; please try again." },
  "priorities.factor.assigned_to_you": { tr: "Size atandı", en: "Assigned to you" },
  "priorities.factor.decide_by_overdue": { tr: "Karar son tarihi {value} gün geçti", en: "Decision deadline passed {value} days ago" },
  "priorities.factor.decide_by_soon": { tr: "Karar son tarihine {value} gün", en: "Decision deadline in {value} days" },
  "priorities.rule.ownership": { tr: "Karar sahibi: vaka size atanmışsa +10; karar son tarihi geçmişse +20, 3 gün içindeyse +10.", en: "Decision owner: +10 if the case is assigned to you; +20 if its decision deadline has passed, +10 if it is within 3 days." },
  "nav.priorities": { tr: "Öncelikler", en: "Priorities" },
  "priorities.subtitle": { tr: "Açık vakalar, sinyaller, vadesi geçen aksiyonlar, gözden geçirmeler ve onayınızı bekleyen kalemler tek sırada; her puanın nedeni görünür.", en: "Open cases, signals, overdue actions, reviews and items awaiting your approval in one ranked list; every score shows its reasons." },
  "priorities.method": { tr: "Kural tabanlı sıralama (rules_v4): yapay zekâ kullanılmaz; puan yalnızca kayıtlı verilerden ve aşağıdaki kurallardan hesaplanır.", en: "Rule-based ranking (rules_v4): no AI is used; the score is computed only from recorded data and the rules below." },
  "priorities.loading": { tr: "Öncelikler hesaplanıyor…", en: "Calculating priorities\u2026" },
  "priorities.error.unauthorized": { tr: "Oturum gerekli.", en: "Sign-in required." },
  "priorities.error.forbidden": { tr: "Öncelikleri görme yetkiniz yok.", en: "You are not allowed to view priorities." },
  "priorities.error.failed": { tr: "Öncelikler yüklenemedi.", en: "Priorities could not be loaded." },
  "priorities.summary": { tr: "Özet", en: "Summary" },
  "priorities.sum.actions": { tr: "Aksiyon", en: "Actions" },
  "priorities.sum.cases": { tr: "Açık vaka", en: "Open cases" },
  "priorities.sum.signals": { tr: "Sinyal", en: "Signals" },
  "priorities.sum.reviews": { tr: "Gözden geçirme", en: "Reviews" },
  "priorities.sum.approvals": { tr: "Onayınızda", en: "Awaiting you" },
  "priorities.empty": { tr: "Şu an dikkat gerektiren bir kalem yok.", en: "Nothing needs attention right now." },
  "priorities.why": { tr: "Neden:", en: "Why:" },
  "priorities.due": { tr: "Vade: {date}", en: "Due: {date}" },
  "priorities.owner": { tr: "Sorumlu: {name}", en: "Owner: {name}" },
  "priorities.open": { tr: "Aç", en: "Open" },
  "priorities.scoreLabel": { tr: "Öncelik puanı {score}", en: "Priority score {score}" },
  "priorities.truncated": { tr: "İlk {shown} kalem gösteriliyor (toplam {total}).", en: "Showing the top {shown} items (of {total})." },
  "priorities.howTitle": { tr: "Puan nasıl hesaplanır?", en: "How is the score calculated?" },
  "priorities.generatedAt": { tr: "Hesaplandı: {date}", en: "Calculated: {date}" },
  "priorities.kind.action_overdue": { tr: "Vadesi geçen aksiyon", en: "Overdue action" },
  "priorities.kind.action_due_soon": { tr: "Vadesi yaklaşan aksiyon", en: "Action due soon" },
  "priorities.kind.decision_case": { tr: "Karar bekleyen vaka", en: "Case awaiting decision" },
  "priorities.kind.signal": { tr: "Vakaya bağlanmamış sinyal", en: "Signal not linked to a case" },
  "priorities.kind.review_overdue": { tr: "Geciken gözden geçirme", en: "Overdue review" },
  "priorities.kind.review_due_soon": { tr: "Yaklaşan gözden geçirme", en: "Review due soon" },
  "priorities.kind.execution_approval": { tr: "Yürütme onayı bekliyor", en: "Execution awaiting approval" },
  "priorities.kind.kpi_approval": { tr: "KPI tanımı onay bekliyor", en: "KPI definition awaiting approval" },
  "priorities.factor.life_safety": { tr: "Can güvenliği", en: "Life safety" },
  "priorities.factor.case_critical": { tr: "Kritik vaka", en: "Critical case" },
  "priorities.factor.case_warning": { tr: "Uyarı düzeyinde vaka", en: "Warning-level case" },
  "priorities.factor.case_info": { tr: "Bilgi düzeyinde vaka", en: "Info-level case" },
  "priorities.factor.signal_critical": { tr: "Kritik sinyal", en: "Critical signal" },
  "priorities.factor.signal_warning": { tr: "Uyarı sinyali", en: "Warning signal" },
  "priorities.factor.action_overdue": { tr: "Vadesi geçti", en: "Past due" },
  "priorities.factor.action_overdue_days": { tr: "{value} gün gecikme", en: "{value} days late" },
  "priorities.factor.action_due_soon": { tr: "{value} gün içinde vade", en: "Due in {value} days" },
  "priorities.factor.review_overdue": { tr: "Gözden geçirme gecikti", en: "Review overdue" },
  "priorities.factor.review_overdue_days": { tr: "{value} gün gecikme", en: "{value} days late" },
  "priorities.factor.review_due_soon": { tr: "{value} gün içinde", en: "In {value} days" },
  "priorities.factor.approval_execution": { tr: "Yürütme onayınızı bekliyor", en: "Execution awaiting your approval" },
  "priorities.factor.approval_kpi": { tr: "KPI onayınızı bekliyor", en: "KPI awaiting your approval" },
  "priorities.factor.waiting_days": { tr: "{value} gündür bekliyor", en: "Waiting {value} days" },
  "priorities.factor.age_days": { tr: "{value} gündür açık", en: "Open {value} days" },
  "priorities.factor.confidence": { tr: "Güven %{value}", en: "Confidence {value}%" },
  "priorities.rule.actions": { tr: "Aksiyon: vadesi geçmişse 60 + gecikme günü × 3 (en fazla 30); 3 gün içinde vadesi gelecekse 35–50.", en: "Action: if past due, 60 + days late \u00d7 3 (max 30); if due within 3 days, 35\u201350." },
  "priorities.rule.cases": { tr: "Karar bekleyen vaka: önem (kritik 55, uyarı 35, bilgi 15) + açık kalınan gün (en fazla 15) + güven/10 (en fazla 10). Can güvenliği vakası her zaman en üstte durur.", en: "Case awaiting decision: severity (critical 55, warning 35, info 15) + days open (max 15) + confidence/10 (max 10). A life-safety case always stays at the top." },
  "priorities.rule.signals": { tr: "Vakaya bağlanmamış sinyal: kritik 45, uyarı 25 + açık kalınan gün (en fazla 10). Bilgi düzeyindekiler listelenmez.", en: "Signal not linked to a case: critical 45, warning 25 + days open (max 10). Info-level signals are not listed." },
  "priorities.rule.reviews": { tr: "Gözden geçirme: gecikmişse 40 + gecikme günü × 2 (en fazla 25); 3 gün içindeyse 25–34.", en: "Review: if overdue, 40 + days late \u00d7 2 (max 25); if within 3 days, 25\u201334." },
  "priorities.rule.approvals": { tr: "Onaylar yalnızca yetkili rollere: yürütme 50 + bekleme günü × 2 (en fazla 20); KPI tanımı 30 + bekleme günü (en fazla 10). Dört göz kuralı açıkken kendi hazırladığınız/yazdığınız kalemler gösterilmez.", en: "Approvals only for authorized roles: execution 50 + days waiting \u00d7 2 (max 20); KPI definition 30 + days waiting (max 10). With the four-eyes rule on, items you prepared or authored are not shown." },
  "priorities.rule.cap": { tr: "Puan en fazla 100'dür: ham faktör toplamı 100'ü aşarsa her faktör orantılı ölçeklenir (en büyük kalan yöntemiyle tam sayıya yuvarlanır), böylece gösterilen faktörlerin toplamı daima puana eşittir. Eşitlikte daha eski kalem önce gelir. İlk 25 kalem gösterilir.", en: "Scores are capped at 100: if the raw factor total exceeds 100, every factor is scaled proportionally (rounded to whole points by the largest-remainder method), so the factors shown always add up to the score. On ties the older item comes first. The top 25 items are shown." },
  "api.err.decisionNotFound": { tr: "Karar bulunamadı.", en: "Decision not found." },
  "api.err.reviewDateInvalid": { tr: "Gözden geçirme tarihi geçerli bir gün olmalı (YYYY-AA-GG).", en: "Review date must be a valid day (YYYY-MM-DD)." },
  "api.err.reviewDatePast": { tr: "Gözden geçirme tarihi geçmişte olamaz.", en: "Review date cannot be in the past." },
  "api.err.reviewDateTooFar": { tr: "Gözden geçirme tarihi en fazla 5 yıl ileride olabilir.", en: "Review date can be at most 5 years ahead." },
  "reviews.title": { tr: "Karar gözden geçirmeleri", en: "Decision reviews" },
  "reviews.subtitle": { tr: "Alınan kararların sonucunu belirlenen tarihte gözden geçirin. Gözden geçirme, karar için bir sonuç kaydedildiğinde tamamlanır.", en: "Review the result of decisions on a set date. A review is completed when an outcome is recorded for the decision." },
  "reviews.loading": { tr: "Gözden geçirmeler yükleniyor…", en: "Loading reviews\u2026" },
  "reviews.loadFailed": { tr: "Gözden geçirmeler yüklenemedi.", en: "Reviews could not be loaded." },
  "reviews.empty": { tr: "Bekleyen gözden geçirme yok.", en: "No pending reviews." },
  "reviews.overdue": { tr: "Gecikmiş", en: "Overdue" },
  "reviews.dueSoon": { tr: "7 gün içinde", en: "Within 7 days" },
  "reviews.upcoming": { tr: "İleride", en: "Upcoming" },
  "reviews.dueOn": { tr: "Tarih: {date}", en: "Due: {date}" },
  "reviews.daysOverdue": { tr: "{days} gün gecikti", en: "{days} days overdue" },
  "reviews.dueToday": { tr: "Bugün", en: "Today" },
  "reviews.daysLeft": { tr: "{days} gün kaldı", en: "{days} days left" },
  "reviews.scheduledBy": { tr: "Planlayan: {name}", en: "Scheduled by {name}" },
  "reviews.recordOutcome": { tr: "Sonucu kaydet", en: "Record outcome" },
  "reviews.reschedule": { tr: "Tarihi değiştir", en: "Change date" },
  "reviews.clear": { tr: "Kaldır", en: "Remove" },
  "reviews.save": { tr: "Kaydet", en: "Save" },
  "reviews.cancel": { tr: "Vazgeç", en: "Cancel" },
  "reviews.saving": { tr: "Kaydediliyor…", en: "Saving\u2026" },
  "reviews.scheduleTitle": { tr: "Gözden geçirme planla", en: "Schedule a review" },
  "reviews.decision": { tr: "Karar", en: "Decision" },
  "reviews.date": { tr: "Gözden geçirme tarihi", en: "Review date" },
  "reviews.schedule": { tr: "Planla", en: "Schedule" },
  "reviews.noCandidates": { tr: "Planlanacak karar yok: tüm kararların bekleyen gözden geçirmesi var veya henüz karar kaydedilmedi.", en: "No decisions to schedule: every decision already has a pending review, or none has been recorded yet." },
  "reviews.pickDecision": { tr: "Bir karar seçin", en: "Choose a decision" },
  "reviews.saved": { tr: "Gözden geçirme kaydedildi.", en: "Review saved." },
  "reviews.cleared": { tr: "Gözden geçirme kaldırıldı.", en: "Review removed." },
  "reviews.unchanged": { tr: "Değişiklik yok.", en: "No change." },
  "reviews.readOnly": { tr: "Gözden geçirme planlamak için karar kaydetme yetkisi gerekir.", en: "Scheduling a review requires permission to record decisions." },
  "reviews.failed": { tr: "İşlem başarısız (HTTP {status}).", en: "Request failed (HTTP {status})." },
  "reviews.network": { tr: "Bağlantı hatası; tekrar deneyin.", en: "Connection error; please try again." },
  "kpi.govFourEyesOwnRevision": { tr: "Dört göz kuralı: bu tanımın son revizyonunu siz yazdınız; onayı başka bir yetkili kişi vermelidir.", en: "Four-eyes rule: you authored the latest revision of this definition; a different authorized person must approve it." },
  "settings.governance.title": { tr: "Onay yönetişimi (dört göz)", en: "Approval governance (four-eyes)" },
  "settings.governance.subtitle": { tr: "Açıkken bir kaydı hazırlayan veya yazan kişi aynı kaydı onaylayamaz; onay başka bir yetkili kullanıcıdan gelmelidir. Kural sunucuda uygulanır ve her değişiklik denetim kaydına yazılır.", en: "When on, the person who prepared or authored a record cannot approve that same record; approval must come from another authorized user. The rule is enforced on the server and every change is written to the audit log." },
  "settings.governance.execution": { tr: "Yürütme hazırlıkları: hazırlayan onaylayamaz", en: "Execution preparations: preparer cannot approve" },
  "settings.governance.kpi": { tr: "KPI tanım onayı: revizyonu yazan onaylayamaz", en: "KPI definition approval: revision author cannot approve" },
  "settings.governance.on": { tr: "Açık", en: "On" },
  "settings.governance.off": { tr: "Kapalı", en: "Off" },
  "settings.governance.save": { tr: "Kaydet", en: "Save" },
  "settings.governance.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "settings.governance.saved": { tr: "Onay yönetişimi kaydedildi.", en: "Approval governance saved." },
  "settings.governance.unchanged": { tr: "Değişiklik yok.", en: "No changes." },
  "settings.governance.loading": { tr: "Politika yükleniyor…", en: "Loading policy…" },
  "settings.governance.readOnly": { tr: "Bu politikayı yalnızca kurum yöneticisi (kullanıcı yönetimi yetkisi) değiştirebilir.", en: "Only an organization administrator (user management permission) can change this policy." },
  "settings.governance.lastChanged": { tr: "Son değişiklik: {name}, {date}", en: "Last changed: {name}, {date}" },
  "settings.governance.neverChanged": { tr: "Varsayılan: kapalı (tek kişi onayı). Henüz değiştirilmedi.", en: "Default: off (single-person approval). Not changed yet." },
  "settings.governance.approverHint": { tr: "Açmadan önce her onay türü için en az iki yetkili kullanıcı olduğundan emin olun; aksi halde kayıtlar onay bekler.", en: "Before turning this on, make sure at least two authorized users exist for each approval type; otherwise records will wait for approval." },
  "settings.governance.failed": { tr: "Politika yüklenemedi (HTTP {status}).", en: "Could not load the policy (HTTP {status})." },
  "settings.governance.network": { tr: "Ağ hatası; politika işlenemedi.", en: "Network error; the policy could not be processed." },
  "actions.fourEyesActive": { tr: "Dört göz kuralı açık: hazırladığınız bir yürütme hazırlığını siz onaylayamazsınız.", en: "Four-eyes rule is on: you cannot approve an execution preparation that you prepared." },
  "actions.fourEyesOwn": { tr: "Sizin hazırlığınız — başka bir yetkili onaylamalı.", en: "Prepared by you — another authorized user must approve." },
  "api.err.bitrixSyncFailed": { tr: "Bitrix24 senkron adımı başarısız oldu; ayrıntı sunucu günlüğünde.", en: "A Bitrix24 sync step failed; details are in the server log." },
  "api.err.connectorRunFailed": { tr: "Konnektör çalıştırması başarısız oldu; ayrıntı yetkili yöneticiye açıktır.", en: "The connector run failed; details are available to authorized administrators." },
  "api.err.signalUpdateFailed": { tr: "Sinyal planı güncellenemedi.", en: "Signal plan update failed." },
  "api.err.signalNoteFailed": { tr: "Sinyal notu eklenemedi.", en: "Could not add signal note." },
  "api.err.externalContextLinkFailed": { tr: "Dış bağlam bağlanamadı.", en: "External context link failed." },
  "api.err.externalContextIngestFailed": { tr: "Dış bağlam verisi alınamadı.", en: "External context ingestion failed." },
  "api.err.externalContextReviewFailed": { tr: "Dış bağlam incelemesi kaydedilemedi.", en: "External context review failed." },
  "api.err.kpiValidationFailed": { tr: "KPI tanımı doğrulanamadı.", en: "Validation failed." },
  "api.err.kpiApprovalFailed": { tr: "KPI tanımı onaylanamadı.", en: "Approval failed." },
  "api.err.reportSaveFailed": { tr: "Rapor kaydedilemedi.", en: "Could not save report." },
  "api.err.streamPollFailed": { tr: "Olay akışı okunamadı; yeniden denenecek.", en: "The event stream could not be read; it will be retried." },
  "api.err.actionUpdateFailed": { tr: "Aksiyon güncellenemedi.", en: "The action could not be updated." },
  "api.err.executionIntentFailed": { tr: "Yürütme hazırlığı işlenemedi.", en: "The execution preparation could not be processed." },
  "api.err.outcomeMeasureFailed": { tr: "Sonuç ölçülemedi.", en: "The outcome could not be measured." },
  "api.err.aiProviderFailed": { tr: "AI sağlayıcısı yanıt üretemedi; daha sonra tekrar deneyin.", en: "The AI provider could not produce a response; try again later." },
  "api.err.businessProfileFailed": { tr: "İş profili işlenemedi.", en: "The business profile could not be processed." },
  "api.err.survivorshipFailed": { tr: "Güven sırası politikası kaydedilemedi.", en: "The survivorship policy could not be saved." },
  "api.err.identityConflictFailed": { tr: "Kimlik çakışması çözülemedi.", en: "The identity conflict could not be resolved." },
  "api.err.decisionFailed": { tr: "Karar kaydedilemedi.", en: "The decision could not be recorded." },
  "api.err.caseSignalFailed": { tr: "Vaka ile sinyal bağlanamadı.", en: "The case and signal could not be linked." },
  "api.err.mappingConflict": { tr: "Konnektör konfigürasyonu bu sırada değişti. Güncel eşlemeyi yeniden yükleyin.", en: "The connector configuration changed in the meantime. Reload the current mapping." },
  "api.err.syncBusy": { tr: "Bu konnektör için zaten çalışan bir senkronizasyon var.", en: "A sync is already running for this connector." },
  "api.err.solutionCaseFailed": { tr: "Analiz karar vakasına dönüştürülemedi.", en: "The analysis could not be turned into a decision case." },
  "api.err.requestTimeout15": { tr: "İstek zaman aşımına uğradı (15sn).", en: "The request timed out (15 s)." },
  "api.err.requestFailed": { tr: "İstek başarısız oldu.", en: "The request failed." },
  "api.err.queryTimeout10": { tr: "Sorgu zaman aşımına uğradı (10sn).", en: "The query timed out (10 s)." },
  "api.err.queryFailed": { tr: "Sorgu çalıştırılamadı.", en: "The query could not be run." },
  "api.err.headerPathPlaceholder": { tr: "başlık", en: "title" },
  "api.err.requestBodyTooLarge": { tr: "İstek gövdesi çok büyük.", en: "The request body is too large." },
  "api.err.invalidRequestBody": { tr: "Geçersiz istek gövdesi.", en: "Invalid request body." },
  "api.err.bodyPathPlaceholder": { tr: "gövde", en: "body" },
  "api.err.syncStartFailed": { tr: "Senkron başlatılamadı.", en: "Sync could not be started." },
  "api.err.syncFailed": { tr: "Senkron başarısız oldu.", en: "Sync failed." },
  "api.err.fileParseFailed": { tr: "Dosya ayrıştırılamadı.", en: "The file could not be parsed." },
  "api.err.importStartFailed": { tr: "İçe aktarma başlatılamadı.", en: "Import could not be started." },
  "api.err.importFailed": { tr: "İçe aktarma başarısız oldu.", en: "Import failed." },
  "api.err.optimizationInputInvalid": { tr: "Optimizasyon girdisi geçersiz.", en: "The optimization input is invalid." },
  "api.err.unknown": { tr: "Bilinmeyen hata.", en: "Unknown error." },
  "api.err.textExtractFailed": { tr: "Dosyadan metin çıkarılamadı.", en: "Text could not be extracted from the file." },
  "api.err.scenarioCompareInvalid": { tr: "Senaryo karşılaştırması geçersiz.", en: "The scenario comparison is invalid." },
  "api.rate.anonymous": { tr: "Oturumsuz istek sınırı aşıldı ({max} istek / 10 dk). Kurumsal oturum açın ya da {retryAfterSec} sn sonra tekrar deneyin.", en: "Anonymous request limit exceeded ({max} requests / 10 min). Sign in with an organization account or retry in {retryAfterSec} s." },
  "api.rate.apiKey": { tr: "API anahtarı hız sınırı aşıldı (dakikada {limit}). {retryAfterSec} sn sonra tekrar deneyin.", en: "API key rate limit exceeded ({limit} per minute). Retry in {retryAfterSec} s." },
  "api.rate.org": { tr: "Kurum istek sınırı aşıldı (dakikada {limit}). {retryAfterSec} sn sonra tekrar deneyin.", en: "Organization request limit exceeded ({limit} per minute). Retry in {retryAfterSec} s." },
  "api.rate.login": { tr: "Çok fazla başarısız giriş denemesi. {retryAfterSec} saniye sonra tekrar deneyin.", en: "Too many failed sign-in attempts. Retry in {retryAfterSec} seconds." },
  "api.rate.password": { tr: "Çok fazla hatalı parola denemesi. {retryAfterSec} saniye sonra tekrar deneyin.", en: "Too many incorrect password attempts. Retry in {retryAfterSec} seconds." },
  "api.rate.ai": { tr: "AI istek sınırı aşıldı (kurum başına dakikada {limit}). {retryAfterSec} sn sonra tekrar deneyin.", en: "AI request limit exceeded ({limit} per minute per organization). Retry in {retryAfterSec} s." },
  "api.err.invalidLimit": { tr: "Geçersiz limit: {value}", en: "Invalid limit: {value}" },
  "api.err.bootstrapUnavailable": { tr: "İlk kurulum şu anda kullanılamıyor.", en: "Initial setup is not available right now." },
  "api.err.bootstrapRateLimited": { tr: "Çok fazla kurulum denemesi. Daha sonra tekrar deneyin.", en: "Too many setup attempts. Please try again later." },
  "api.err.bootstrapClosed": { tr: "İlk kurulum kapalı.", en: "Initial setup is closed." },
  "api.err.bootstrapUnverified": { tr: "Kurulum doğrulanamadı.", en: "Setup could not be verified." },
  "api.err.migrationApprovalPending": { tr: "Veritabanı migration onayı bekliyor.", en: "The database migration is awaiting approval." },
  "api.err.bootstrapAlreadyClosed": { tr: "İlk kurulum zaten kapalı.", en: "Initial setup is already closed." },
  "api.err.emailAlreadyRegistered": { tr: "Bu e-posta adresi zaten kayıtlı.", en: "This email address is already registered." },
  "api.err.bootstrapFailed": { tr: "İlk kurulum tamamlanamadı. Sunucu kayıtlarını kontrol edin.", en: "Initial setup could not be completed. Check the server logs." },
  "api.err.connectorNotFileImport": { tr: "Bu konnektör dosya içe aktarma türünde değil; senkron için /sync kullanın.", en: "This connector is not a file import connector; use /sync to synchronize." },
  "api.err.file5mbLimit": { tr: "Dosya 5 MB sınırını aşıyor.", en: "The file exceeds the 5 MB limit." },
  "api.err.multipartExpected": { tr: "multipart/form-data bekleniyordu.", en: "multipart/form-data was expected." },
  "api.err.fileFieldExpected": { tr: "'file' alanında dosya bekleniyordu.", en: "A file was expected in the 'file' field." },
  "api.err.fileEmpty": { tr: "Dosya boş.", en: "The file is empty." },
  "api.err.fileNoRows": { tr: "Dosyada veri satırı yok.", en: "The file contains no data rows." },
  "api.err.fileConnectorNotSchedulable": { tr: "Dosya içe aktarma konnektörü zamanlanamaz; her yükleme bir senkron çalıştırmasıdır.", en: "A file import connector cannot be scheduled; each upload is a sync run." },
  "api.err.fileConnectorUsesImport": { tr: "Dosya konnektörü dosya yüklemesiyle çalışır: POST /api/connectors/[id]/import (multipart, alan adı 'file').", en: "A file connector runs through file upload: POST /api/connectors/[id]/import (multipart, field name 'file')." },
  "api.err.sqlAdhocDisabled": { tr: "Ad-hoc SQL connector bu kurulumda kapatıldı (ABYS_SQL_ADHOC_CONNECTOR=disabled). Zamanlanmış SQL connector'ı kullanın.", en: "The ad-hoc SQL connector is disabled on this installation (ABYS_SQL_ADHOC_CONNECTOR=disabled). Use the scheduled SQL connector." },
  "api.err.sqlSecretMissing": { tr: "Bağlantı sırrı ayarlanmamış: {value}", en: "Connection secret is not set: {value}" },
  "api.err.sqlPlainConnectionString": { tr: "Açık bağlantı dizesi kabul edilmiyor; connectionStringEnvVar (ABYS_CONN_*) kullanın.", en: "A plain connection string is not accepted; use connectionStringEnvVar (ABYS_CONN_*)." },
  "api.err.sqlTargetRejected": { tr: "SQL hedefi reddedildi ({value}). İç ağ hostları ABYS_SQL_CONNECTOR_ALLOWED_HOSTS ile açıkça izinlenmelidir.", en: "SQL target rejected ({value}). Internal network hosts must be explicitly allowed with ABYS_SQL_CONNECTOR_ALLOWED_HOSTS." },
  "api.err.payloadTooLarge": { tr: "payload en fazla {value} bayt (serileştirilmiş) olmalı.", en: "payload must be at most {value} bytes (serialized)." },
  "api.err.identityConflictActionRequired": { tr: "Kimlik çakışması için accept_proposed veya keep_existing action'ı gerekli.", en: "An identity conflict requires the accept_proposed or keep_existing action." },
  "api.err.file2mbLimit": { tr: "Dosya 2 MB sınırını aşıyor.", en: "The file exceeds the 2 MB limit." },
  "api.err.duplicateHeaderColumn": { tr: "Başlık satırında tekrarlanan sütun: '{value}'.", en: "Duplicate column in the header row: '{value}'." },
  "api.err.maxUploadRows": { tr: "En fazla {value} satır yüklenebilir.", en: "At most {value} rows can be uploaded." },
  "api.err.mappingJsonInvalid": { tr: "Eşleme JSON'u geçersiz.", en: "The mapping JSON is invalid." },
  "api.err.mappingFormatInvalid": { tr: "Eşleme biçimi geçersiz.", en: "The mapping format is invalid." },
  "api.err.columnsNotAutoMapped": { tr: "Sütunlar otomatik eşlenemedi; tarih ve değer sütunlarını seçin.", en: "Columns could not be mapped automatically; select the date and value columns." },
  "api.err.maxKpiPoints": { tr: "En fazla {value} KPI noktası yüklenebilir.", en: "At most {value} KPI points can be uploaded." },
  "api.err.fileHasInvalidRows": { tr: "Dosyada hatalı satırlar var; hiçbir kayıt yazılmadı.", en: "The file has invalid rows; no records were written." },
  "api.err.observationNotAccepted": { tr: "Yalnızca kabul edilmiş bir gözlem vakaya bağlanabilir.", en: "Only an accepted observation can be linked to a case." },
  "api.err.invalidInput": { tr: "Geçersiz girdi: {value}", en: "Invalid input: {value}" },
  "api.err.reviewDecisionInvalid": { tr: "decision accepted veya rejected olmalı.", en: "decision must be accepted or rejected." },
  "api.err.observationNotFound": { tr: "Gözlem bulunamadı.", en: "Observation not found." },
  "api.err.reviewStatusInvalid": { tr: "Geçersiz inceleme durumu.", en: "Invalid review status." },
  "api.err.bodyTooLarge": { tr: "Gövde çok büyük.", en: "The request body is too large." },
  "api.err.invalidJson": { tr: "Geçersiz JSON.", en: "Invalid JSON." },
  "api.err.exposureInvalid": { tr: "Maruziyet profili geçersiz.", en: "The exposure profile is invalid." },
  "api.err.unknownSectorId": { tr: "Bilinmeyen sektör kimliği.", en: "Unknown sector ID." },
  "api.err.configInvalid": { tr: "Yapılandırma geçersiz.", en: "The configuration is invalid." },
  "api.err.forecastMinPoints": { tr: "Tahmin için en az {value} sayısal gözlem gerekir.", en: "A forecast requires at least {value} numeric observations." },
  "api.err.fxParamsRequired": { tr: "from, to (ISO 4217) ve date (YYYY-AA-GG) gerekli.", en: "from, to (ISO 4217) and date (YYYY-MM-DD) are required." },
  "api.err.fxProvidersDisabled": { tr: "Kur sağlayıcıları ABYS_FX_PROVIDER=none ile kapatılmış.", en: "Exchange-rate providers are disabled with ABYS_FX_PROVIDER=none." },
  "api.err.fxRangeInvalid": { tr: "Tarih aralığı geçersiz veya çok geniş (en fazla ~2 yıl).", en: "The date range is invalid or too wide (at most ~2 years)." },
  "api.err.invalidSource": { tr: "Geçersiz source: {value}", en: "Invalid source: {value}" },
  "api.err.bitrixOrgUnbound": { tr: "Bitrix24 webhook bir kuruma bağlanmamış (BITRIX24_WEBHOOK_ORG_ID).", en: "The Bitrix24 webhook is not bound to an organization (BITRIX24_WEBHOOK_ORG_ID)." },
  "api.err.bitrixTokenNotAuthorized": { tr: "Bu webhook token'ı bu kurum için yetkili değil.", en: "This webhook token is not authorized for this organization." },
  "api.err.definitionNotFound": { tr: "Tanım bulunamadı.", en: "Definition not found." },
  "api.err.decisionIdRequired": { tr: "Geçerli bir karar kimliği gerekli.", en: "A valid decision ID is required." },
  "api.err.outcomeConflictsVerified": { tr: "Bu karar için doğrulanmış KPI ölçümü \"{value}\" sonucunu gösteriyor; çelişen sonuç kaydedilemez.", en: "The verified KPI measurement for this decision shows \"{value}\"; a conflicting outcome cannot be recorded." },
  "api.err.reportNotFound": { tr: "Rapor bulunamadı.", en: "Report not found." },
  "api.err.scenarioMissingValues": { tr: "Yetersiz veri: {value} için ölçülen KPI veya kendi değerinizi girin.", en: "Insufficient data: enter a measured KPI or your own value for {value}." },
  "api.err.mustBeNumeric": { tr: "{value} sayısal olmalı.", en: "{value} must be numeric." },
  "api.err.scenarioInvalidValues": { tr: "Yetersiz veri: {value} için geçerli değer gerekli (payda 0 olamaz, değerler tutarlı olmalı).", en: "Insufficient data: a valid value is required for {value} (the denominator cannot be 0 and values must be consistent)." },
  "api.err.sectorNotFound": { tr: "Sektör bulunamadı.", en: "Sector not found." },
  "api.err.invalidNace": { tr: "Geçersiz NACE kodu.", en: "Invalid NACE code." },
  "api.err.unknownPriority": { tr: "Bu sektörde olmayan öncelik: {value}", en: "Priority not available in this sector: {value}" },
  "api.err.solutionRunNotFound": { tr: "Çözüm aracı çalıştırması bulunamadı.", en: "Solution tool run not found." },
  "api.err.solutionToolNotFound": { tr: "Çözüm aracı bulunamadı.", en: "Solution tool not found." },
  "api.err.multipartUnreadable": { tr: "multipart/form-data okunamadı.", en: "multipart/form-data could not be read." },
  "api.err.toolSourceRequired": { tr: "Örnek veri için { source: 'sample' }, bağlı veri için { source: 'connected' } gönderin veya dosya yükleyin.", en: "Send { source: 'sample' } for sample data or { source: 'connected' } for connected data, or upload a file." },
  "api.err.toolConnectedUnsupported": { tr: "Bu araç henüz bağlı veriden çalışmıyor; dosya yükleyin.", en: "This tool does not run on connected data yet; upload a file." },
  "api.err.toolConnectedNoRecords": { tr: "Bağlı veride bu analiz için kayıt yok. Gerekli: {value}. Bir konnektör bağlayıp senkronlayın veya dosya yükleyin.", en: "Connected data has no records for this analysis. Required: {value}. Connect and sync a connector or upload a file." },
  "api.err.noDataRows": { tr: "Veri satırı yok.", en: "There are no data rows." },
  "api.err.maxProcessedRows": { tr: "En fazla {value} satır işlenir.", en: "At most {value} rows are processed." },
  "api.err.signalNotFound": { tr: "Sinyal bulunamadı.", en: "Signal not found." },
  "api.err.signalOwnerSlaTogether": { tr: "Sinyal sorumlusu ve SLA son tarihi birlikte güncellenmelidir.", en: "Signal owner and SLA deadline must be updated together." },
  "api.err.signalOwnerInvalid": { tr: "Geçersiz sinyal sorumlusu.", en: "Invalid signal owner." },
  "api.err.signalSlaInvalid": { tr: "Geçersiz sinyal SLA son tarihi.", en: "Invalid signal SLA deadline." },
  "api.err.signalOwnerSlaClearTogether": { tr: "Sinyal sorumlusu ve SLA son tarihi birlikte temizlenmelidir.", en: "Signal owner and SLA deadline must be cleared together." },
  "api.err.signalStatusInvalid": { tr: "Geçersiz sinyal durumu.", en: "Invalid signal status." },
  "api.err.webhookEncryptionMissing": { tr: "Webhook sır şifrelemesi yapılandırılmamış.", en: "Webhook secret encryption is not configured." },
  "api.err.webhookEncryptionMissingOperator": { tr: "Webhook sır şifrelemesi yapılandırılmamış; operatörden ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY değerini yapılandırmasını isteyin.", en: "Webhook secret encryption is not configured; ask the operator to configure ABYS_WEBHOOK_SECRET_ENCRYPTION_KEY." },
  "api.err.deliveryInProgress": { tr: "Bu teslimat şu an işleniyor; kısa süre sonra yeniden deneyin.", en: "This delivery is being processed; retry shortly." },
  "api.auth.currentPasswordInvalid": {
    tr: "Mevcut parola hatalı.",
    en: "The current password is incorrect.",
  },
  "api.auth.passwordSame": {
    tr: "Yeni parola mevcut parolayla aynı olamaz.",
    en: "The new password cannot be the same as the current password.",
  },
  "api.auth.userNotFound": { tr: "Kullanıcı bulunamadı.", en: "User not found." },
  "api.auth.sessionNotFound": { tr: "Oturum bulunamadı.", en: "Session not found." },
  "api.auth.tooManyPasswordAttempts": {
    tr: "Çok fazla hatalı parola denemesi.",
    en: "Too many incorrect password attempts.",
  },
  "pwChange.required": {
    tr: "Devam etmek için önce parolanızı değiştirmeniz gerekiyor.",
    en: "You must change your password before continuing.",
  },
  "pwChange.knownPassword": {
    tr: "Bu parola herkesçe bilinen demo parolasıdır ve kullanılamaz.",
    en: "This is the publicly known demo password and cannot be used.",
  },
  "pwChange.title": { tr: "Parolanızı değiştirin", en: "Change your password" },
  "pwChange.body": {
    tr: "Bu hesabın parolası herkesçe bilinen demo parolası veya güncel parola politikasının altında. Hesabınızı korumak için ürünü kullanmadan önce yeni bir parola belirleyin; değişiklikten sonra diğer oturumlar kapatılır.",
    en: "This account's password is the publicly known demo password or below the current password policy. To protect your account, set a new password before using the product; other sessions will be signed out after the change.",
  },
  "pwChange.continue": { tr: "Panele devam et", en: "Continue to dashboard" },
  "pwChange.logout": { tr: "Çıkış yap", en: "Sign out" },
  "mfa.codeRequired": {
    tr: "Doğrulama uygulamanızdaki 6 haneli kodu girin.",
    en: "Enter the 6-digit code from your authenticator app.",
  },
  "mfa.codeInvalid": {
    tr: "Doğrulama kodu hatalı veya daha önce kullanılmış.",
    en: "The verification code is wrong or was already used.",
  },
  "mfa.unavailable": {
    tr: "İki adımlı doğrulama bu kurulumda yapılandırılmamış.",
    en: "Two-step verification is not configured on this installation.",
  },
  "mfa.alreadyEnabled": {
    tr: "İki adımlı doğrulama zaten açık.",
    en: "Two-step verification is already on.",
  },
  "mfa.failed": {
    tr: "İşlem tamamlanamadı. Tekrar deneyin.",
    en: "The request could not be completed. Try again.",
  },
  "mfa.title": {
    tr: "İki adımlı doğrulama",
    en: "Two-step verification",
  },
  "mfa.help": {
    tr: "Girişte parolaya ek olarak telefonunuzdaki doğrulama uygulamasının (Google Authenticator, Microsoft Authenticator vb.) ürettiği kod istenir. Parolanız çalınsa bile hesabınıza girilemez.",
    en: "Sign-in asks for a code from the authenticator app on your phone (Google Authenticator, Microsoft Authenticator, etc.) in addition to your password. A stolen password alone cannot open your account.",
  },
  "mfa.on": {
    tr: "Açık",
    en: "On",
  },
  "mfa.off": {
    tr: "Kapalı",
    en: "Off",
  },
  "mfa.enable": {
    tr: "Aç",
    en: "Turn on",
  },
  "mfa.disable": {
    tr: "Kapat",
    en: "Turn off",
  },
  "mfa.confirm": {
    tr: "Kodu doğrula ve aç",
    en: "Verify code and turn on",
  },
  "mfa.code": {
    tr: "Doğrulama kodu",
    en: "Verification code",
  },
  "mfa.setupBody": {
    tr: "Doğrulama uygulamasında “Kurulum anahtarı gir” seçeneğini açın, aşağıdaki anahtarı yazın (tür: zamana dayalı) ve uygulamanın gösterdiği 6 haneli kodu girin.",
    en: "In your authenticator app choose “Enter a setup key”, type the key below (type: time-based) and enter the 6-digit code it shows.",
  },
  "mfa.openApp": {
    tr: "Telefondaysanız doğrulama uygulamasında aç",
    en: "On your phone? Open in the authenticator app",
  },
  "mfa.recoveryTitle": {
    tr: "Kurtarma kodlarınızı şimdi kaydedin",
    en: "Save your recovery codes now",
  },
  "mfa.recoveryBody": {
    tr: "Telefonunuzu kaybederseniz bu kodlarla girersiniz. Her kod bir kez kullanılır ve kodlar bir daha gösterilmez.",
    en: "Use these to sign in if you lose your phone. Each code works once and they are not shown again.",
  },
  "mfa.recoverySaved": {
    tr: "Kaydettim",
    en: "I saved them",
  },
  "mfa.loginHint": {
    tr: "Telefonunuz yanınızda değilse kurtarma kodlarınızdan birini yazabilirsiniz.",
    en: "If you don't have your phone, you can enter one of your recovery codes.",
  },
  "mfa.requiredTitle": {
    tr: "Hesabınızı koruyun",
    en: "Protect your account",
  },
  "mfa.requiredBody": {
    tr: "Yönetici hesaplarında iki adımlı doğrulama zorunludur. Kurulumu tamamlayınca panele devam edebilirsiniz.",
    en: "Two-step verification is mandatory for administrator accounts. You can continue to the dashboard after setting it up.",
  },
  "mfa.reset": {
    tr: "İki adımlı doğrulamayı sıfırla",
    en: "Reset two-step verification",
  },
  "mfa.resetConfirm": {
    tr: "Emin misiniz? Sıfırla",
    en: "Are you sure? Reset",
  },
  "mfa.resetDone": {
    tr: "İki adımlı doğrulama kaldırıldı; kullanıcı yeniden kurabilir.",
    en: "Two-step verification was removed; the user can set it up again.",
  },
  "api.actions.invalidId": {
    tr: "Geçersiz aksiyon kimliği.",
    en: "Invalid action id.",
  },
  "api.actions.invalidStatus": {
    tr: "Geçersiz aksiyon durumu.",
    en: "Invalid action status.",
  },
  "api.outcomes.invalidDecisionId": {
    tr: "Geçersiz karar kimliği.",
    en: "Invalid decision id.",
  },
  "api.outcomes.invalidLimit": { tr: "Geçersiz limit.", en: "Invalid limit." },
  "api.outcomes.limitRange": {
    tr: "Limit 1 ile 100 arasında olmalı.",
    en: "The limit must be between 1 and 100.",
  },
  "api.outcomes.decisionNotFound": {
    tr: "Karar kaydı bulunamadı.",
    en: "Decision record not found.",
  },
  "api.decisions.alreadyDecided": {
    tr: "Bu vaka için karar zaten kaydedilmiş; ikinci onay yeni aksiyon üretmez.",
    en: "A decision is already recorded for this case; a second approval does not create another action.",
  },
  "api.decisions.caseNotDecidable": {
    tr: "Bu vaka karar almaya uygun değil (ör. arşivlenmiş); karar ve aksiyon oluşturulmadı.",
    en: "This case cannot take a decision (e.g. it is archived); no decision or action was created.",
  },
  "api.users.emailExists": {
    tr: "Bu e-posta ile bir kullanıcı zaten var.",
    en: "A user with this email already exists.",
  },
  "api.users.lastAdminProtected": {
    tr: "Son aktif sistem yöneticisi düşürülemez veya devre dışı bırakılamaz.",
    en: "The last active system administrator cannot be demoted or disabled.",
  },
  "api.scenarios.invalidSector": { tr: "Geçersiz sektör.", en: "Invalid sector." },
  "api.scenarios.invalidBody": {
    tr: "Geçersiz istek gövdesi.",
    en: "Invalid request body.",
  },
  "api.scenarios.templateNotFound": {
    tr: "Senaryo şablonu bulunamadı.",
    en: "Scenario template not found.",
  },
  "api.common.invalidLabel": { tr: "Geçersiz etiket.", en: "Invalid label." },
  "api.quality.limitInteger": {
    tr: "limit tam sayı olmalı",
    en: "limit must be an integer",
  },
  "api.quality.limitRange": {
    tr: "limit 1 ile 500 arasında olmalı",
    en: "limit must be between 1 and 500",
  },
  "api.quality.quarantineNotFound": {
    tr: "Karantina kaydı bulunamadı.",
    en: "Quarantine record not found.",
  },
  "api.quality.maxAgeInteger": {
    tr: "maxAgeDays tam sayı olmalı",
    en: "maxAgeDays must be an integer",
  },
  "api.quality.maxAgeRange": {
    tr: "maxAgeDays 1 ile 3650 arasında olmalı",
    en: "maxAgeDays must be between 1 and 3650",
  },
  "api.forecast.failed": { tr: "Tahmin üretilemedi.", en: "Forecast could not be produced." },
  "api.forecast.noTimestamp": {
    tr: "Tahmin anlık görüntüsü için zaman damgası yok.",
    en: "The forecast snapshot has no timestamp.",
  },
  "api.connectors.notFound": { tr: "Konnektör bulunamadı.", en: "Connector not found." },
  "api.connectors.disabled": { tr: "Konnektör devre dışı.", en: "Connector is disabled." },
  "api.connectors.adapterNotFound": { tr: "Adaptör bulunamadı.", en: "Adapter not found." },
  "api.connectors.testUnsupported": {
    tr: "Bu adaptör bağlantı testini desteklemiyor.",
    en: "This adapter does not support connection testing.",
  },
  "api.connectors.unknown": { tr: "Bilinmeyen konnektör.", en: "Unknown connector." },
  "api.connectors.unsupportedMethod": {
    tr: "Desteklenmeyen metod. İzin verilenler: {methods}",
    en: "Unsupported method. Allowed: {methods}",
  },
  "api.connectors.invalidUrl": { tr: "Geçersiz URL.", en: "Invalid URL." },
  "api.connectors.schemeNotAllowed": {
    tr: "Yalnızca http/https şemasına izin verilir.",
    en: "Only the http/https scheme is allowed.",
  },
  "api.connectors.ssrfBlocked": {
    tr: "İç ağ hedeflerine erişim reddedildi (SSRF koruması).",
    en: "Access to internal network targets was denied (SSRF protection).",
  },
  "api.connectors.remoteError": {
    tr: "Uzak sunucu hata döndü: {status}",
    en: "The remote server returned an error: {status}",
  },
  "api.connectors.emptyResponse": {
    tr: "Uzak sunucu boş yanıt döndürdü.",
    en: "The remote server returned an empty response.",
  },
  "api.connectors.invalidConfig": {
    tr: "Geçersiz konfigürasyon: {details}",
    en: "Invalid configuration: {details}",
  },
  "api.connectors.wsdl.rate_limited": { tr: "WSDL keşfi istek sınırı aşıldı; bir dakika sonra tekrar deneyin.", en: "WSDL discovery rate limit exceeded; try again in a minute." },
  "api.connectors.wsdl.invalid_request": { tr: "Geçersiz WSDL keşif isteği.", en: "Invalid WSDL discovery request." },
  "api.connectors.wsdl.invalid_url": { tr: "WSDL adresi HTTPS olmalı; kimlik bilgisi veya parça (#) içeremez.", en: "The WSDL URL must be HTTPS and must not contain credentials or a fragment (#)." },
  "api.connectors.wsdl.host_not_allowed": { tr: "WSDL hostu ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS içinde tam host:port olarak izinli değil veya ağ politikasınca reddedildi.", en: "The WSDL host is not allowed as an exact host:port in ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS or was rejected by network policy." },
  "api.connectors.wsdl.fetch_failed": { tr: "WSDL alınamadı.", en: "The WSDL could not be retrieved." },
  "api.connectors.wsdl.redirect_rejected": { tr: "WSDL adresi yönlendirme döndürdü; güvenlik nedeniyle izlenmedi.", en: "The WSDL URL returned a redirect; it was not followed for security reasons." },
  "api.connectors.wsdl.invalid_content_type": { tr: "WSDL yanıtı UTF-8 XML içerik türünde değil.", en: "The WSDL response is not a UTF-8 XML content type." },
  "api.connectors.wsdl.too_large": { tr: "WSDL 2MB sınırını aşıyor.", en: "The WSDL exceeds the 2MB limit." },
  "api.connectors.wsdl.invalid_xml": { tr: "WSDL güvenli XML kurallarını karşılamıyor (DTD, varlık, yorum, CDATA, işleme talimatı kabul edilmez; yalnızca UTF-8).", en: "The WSDL does not meet the safe XML rules (no DTD, entities, comments, CDATA or processing instructions; UTF-8 only)." },
  "api.connectors.wsdl.not_wsdl11": { tr: "Belge desteklenen bir WSDL 1.1 tanımı değil.", en: "The document is not a supported WSDL 1.1 definition." },
  "api.connectors.wsdl.unsupported_construct": { tr: "Desteklenmeyen WSDL yapısı: {construct}. Yalnızca SOAP 1.1/1.2 document/literal wrapped alt kümesi desteklenir.", en: "Unsupported WSDL construct: {construct}. Only the SOAP 1.1/1.2 document/literal wrapped subset is supported." },
  "api.connectors.wsdl.endpoint_rejected": { tr: "WSDL servis adresi reddedildi: HTTPS olmalı, kimlik/parça içermemeli ve WSDL adresiyle aynı kökende olmalı.", en: "The WSDL service address was rejected: it must be HTTPS, contain no credentials/fragment and share the WSDL URL's origin." },
  "api.connectors.wsdl.ambiguous_endpoint": { tr: "WSDL birden fazla uyumlu servis/port içeriyor; birini açıkça seçin.", en: "The WSDL contains more than one compatible service/port; select one explicitly." },
  "api.connectors.wsdl.selection_not_found": { tr: "Seçilen servis/port WSDL'de uyumlu değil.", en: "The selected service/port is not compatible in the WSDL." },
  "api.connectors.wsdl.no_compatible_operation": { tr: "Uyumlu (document/literal wrapped, salt-okunur) SOAP operasyonu bulunamadı.", en: "No compatible (document/literal wrapped, read-only) SOAP operation was found." },
  "api.connectors.wsdl.duplicate_definition": { tr: "WSDL veya XSD aynı adı birden fazla kez tanımlıyor; belirsiz tanım güvenlik nedeniyle reddedildi.", en: "The WSDL or XSD defines the same name more than once; the ambiguous definition was rejected for safety." },
  "api.connectors.wsdl.invalid_definition": { tr: "WSDL'de eksik/geçersiz ad, bozuk QName referansı veya tanımsız bağlama var.", en: "The WSDL has a missing/invalid name, a malformed QName reference or an undefined binding." },
  "api.connectors.invalidMapping": {
    tr: "Geçersiz eşleme: {details}",
    en: "Invalid mapping: {details}",
  },
  "api.connectors.mappingUnchanged": {
    tr: "Eşleme değişmedi.",
    en: "The mapping did not change.",
  },
  "api.connectors.configChanged": {
    tr: "Konnektör konfigürasyonu bu sırada değişti. Güncel eşlemeyi yeniden yükleyin.",
    en: "The connector configuration changed meanwhile. Reload the current mapping.",
  },
  "api.connectors.runNotOwned": {
    tr: "Kaynak çalıştırma bu konnektöre ait değil.",
    en: "The source run does not belong to this connector.",
  },
  "api.connectors.notImplemented": {
    tr: "{adapter} adaptörü henüz uygulanmadı.",
    en: "The {adapter} adapter is not implemented yet.",
  },
  "api.connectors.invalidConnectionString": {
    tr: "Geçersiz bağlantı dizesi.",
    en: "Invalid connection string.",
  },
  "api.connectors.postgresOnly": {
    tr: "Yalnızca postgres:// veya postgresql:// şemasına izin verilir.",
    en: "Only the postgres:// or postgresql:// scheme is allowed.",
  },
  "api.connectors.connectFailed": {
    tr: "Veritabanına bağlanılamadı.",
    en: "Could not connect to the database.",
  },
  "api.connectors.emptyResult": {
    tr: "Sorgu boş sonuç döndürdü.",
    en: "The query returned no results.",
  },
  "api.connectors.querySingle": {
    tr: "Sorgu yalnızca tek bir ifade içerebilir (noktalı virgülle çoklu ifadeye izin verilmez).",
    en: "The query may contain only one statement (multiple statements with semicolons are not allowed).",
  },
  "api.connectors.querySelectOnly": {
    tr: "Sorgu yalnızca SELECT veya WITH ile başlayabilir.",
    en: "The query must start with SELECT or WITH.",
  },
  "api.connectors.queryForbidden": {
    tr: "Salt-okunur olmayan anahtar kelime tespit edildi: {keyword}.",
    en: "A non-read-only keyword was detected: {keyword}.",
  },
  "api.ingest.fileTooLarge": {
    tr: "Dosya çok büyük (5MB sınırı).",
    en: "The file is too large (5MB limit).",
  },
  "api.ingest.invalidForm": { tr: "Geçersiz form verisi.", en: "Invalid form data." },
  "api.ingest.fileRequired": { tr: "Dosya gerekli.", en: "A file is required." },
  "api.ingest.emptyFile": { tr: "Dosya boş.", en: "The file is empty." },
  "api.ingest.emptyText": { tr: "Metin boş olamaz.", en: "Text cannot be empty." },
  "api.ingest.textTooLong": {
    tr: "Metin çok uzun (8000 karakter sınırı).",
    en: "The text is too long (8000 character limit).",
  },
  "api.kpi.labelTooLong": { tr: "Etiket çok uzun.", en: "The label is too long." },
  "api.kpi.notFound": { tr: "Kayıt bulunamadı.", en: "Record not found." },
  "api.integration.invalidKey": {
    tr: "Geçersiz ya da eksik API anahtarı (Authorization: Bearer abys_...).",
    en: "Invalid or missing API key (Authorization: Bearer abys_...).",
  },
  "api.integration.missingScope": {
    tr: "Bu anahtarda events:write kapsamı yok.",
    en: "This key does not have the events:write scope.",
  },
  "api.integration.bodyTooLarge": {
    tr: "Gövde çok büyük (2 MB sınırı).",
    en: "The body is too large (2 MB limit).",
  },
  "api.integration.invalidJson": {
    tr: "Gövde geçerli JSON değil.",
    en: "The body is not valid JSON.",
  },
  "api.integration.emptyEvents": {
    tr: "Olay listesi boş.",
    en: "The event list is empty.",
  },
  "api.integration.batchLimit": {
    tr: "Toplu gönderim sınırı {max} olay.",
    en: "The batch limit is {max} events.",
  },
  "api.integration.keyNameRequired": {
    tr: "Anahtar adı gerekli.",
    en: "A key name is required.",
  },
  "api.integration.invalidScope": {
    tr: "Geçerli kapsam gerekli: {scopes}",
    en: "A valid scope is required: {scopes}",
  },
  "api.integration.keyIdRequired": { tr: "id gerekli.", en: "id is required." },
  "api.integration.keyNotFound": {
    tr: "Anahtar bulunamadı ya da zaten iptal.",
    en: "The key was not found or is already revoked.",
  },
  "api.integration.keyWarning": {
    tr: "Bu anahtar bir daha gösterilmeyecek. Güvenli bir yere kaydedin.",
    en: "This key will not be shown again. Store it in a safe place.",
  },
  "api.cases.caseIdRequired": { tr: "caseId gerekli.", en: "caseId is required." },
  "api.cases.notFound": { tr: "Vaka bulunamadı.", en: "Case not found." },
  "api.causal.linkNotFound": { tr: "Bağlantı bulunamadı.", en: "Link not found." },
  "api.graph.rootRequired": {
    tr: "root parametresi gerekli.",
    en: "The root parameter is required.",
  },
  "api.graph.invalidDirection": {
    tr: "direction outbound, inbound veya both olmalı.",
    en: "direction must be outbound, inbound or both.",
  },
  "api.graph.nodeNotFound": {
    tr: "Grafik düğümü bulunamadı.",
    en: "Graph node not found.",
  },
  "api.graph.ambiguousRoot": {
    tr: "root birden fazla varlıkla eşleşiyor; node id veya entity parametresi belirtin.",
    en: "root matches more than one entity; specify the node id or entity parameter.",
  },
  "api.bitrix.orgIdRequired": {
    tr: "orgId sorgu parametresi gerekli.",
    en: "The orgId query parameter is required.",
  },
  "api.bitrix.payloadTooLarge": {
    tr: "Gövde {max} bayt sınırını aşıyor.",
    en: "The body exceeds the {max} byte limit.",
  },
  "api.bitrix.invalidBody": { tr: "Gövde ayrıştırılamadı.", en: "The body could not be parsed." },
  "api.bitrix.invalidToken": {
    tr: "Geçersiz veya eksik application_token.",
    en: "Invalid or missing application_token.",
  },
  "api.bitrix.orgNotFound": { tr: "Kurum bulunamadı.", en: "Organization not found." },
  "api.analyze.invalidRole": { tr: "Geçersiz rol.", en: "Invalid role." },
  "api.analyze.scenarioRequired": { tr: "Senaryo metni boş olamaz.", en: "The scenario text cannot be empty." },
  "api.analyze.scenarioTooLong": {
    tr: "Senaryo metni çok uzun ({max} karakter sınırı).",
    en: "The scenario text is too long ({max} character limit).",
  },
  "api.documents.fileTooLarge": {
    tr: "Dosya çok büyük (10MB sınırı).",
    en: "The file is too large (10MB limit).",
  },
  "api.documents.invalidForm": { tr: "Geçersiz form verisi.", en: "Invalid form data." },
  "api.documents.fileRequired": { tr: "Dosya gerekli.", en: "A file is required." },
  "api.documents.invalidTitle": {
    tr: "Geçersiz başlık: {details}",
    en: "Invalid title: {details}",
  },
  "api.risk.invalidBody": { tr: "Geçersiz istek gövdesi.", en: "Invalid request body." },
  "api.risk.dataEmpty": { tr: "Veri boş olamaz.", en: "Data cannot be empty." },
  "api.risk.dataTooLong": {
    tr: "Veri çok uzun (12000 karakter sınırı).",
    en: "The data is too long (12000 character limit).",
  },
  "api.common.invalidBody": { tr: "Geçersiz istek gövdesi.", en: "Invalid request body." },
  "api.common.sectorIdRequired": { tr: "sectorId gerekli.", en: "sectorId is required." },
  "api.actions.invalidIntentId": {
    tr: "Geçersiz yürütme niyeti kimliği.",
    en: "Invalid execution intent id.",
  },
  "api.actions.preparationNotFound": {
    tr: "Yürütme hazırlığı bulunamadı.",
    en: "Execution preparation not found.",
  },
  "api.ask.questionRequired": { tr: "Soru gerekli.", en: "A question is required." },
  "api.briefing.missingProfile": { tr: "Eksik profil bilgisi.", en: "Missing profile information." },
  "api.canonical.invalidId": {
    tr: "Geçersiz kanonik varlık kimliği.",
    en: "Invalid canonical entity id.",
  },
  "api.canonical.notFound": { tr: "Kanonik varlık bulunamadı.", en: "Canonical entity not found." },
  "api.canonical.invalidType": {
    tr: "Geçersiz kanonik varlık türü.",
    en: "Invalid canonical entity type.",
  },
  "api.connectors.invalidSchedulerId": {
    tr: "Zamanlayıcı kimliği geçersiz.",
    en: "Invalid scheduler id.",
  },
  "api.cases.dataRequired": { tr: "Operasyonel veri boş olamaz.", en: "Operational data cannot be empty." },
  "api.cases.dataTooLong": {
    tr: "Veri çok uzun ({max} karakter sınırı).",
    en: "The data is too long ({max} character limit).",
  },
  "api.cases.constraintsString": { tr: "Kısıtlar metin olmalı.", en: "Constraints must be text." },
  "api.cases.memoryString": { tr: "Karar hafızası metin olmalı.", en: "Decision memory must be text." },
  "api.cases.sectorString": { tr: "sectorId metin olmalı.", en: "sectorId must be text." },
  "api.demo.productionDisabled": {
    tr: "Bu uç üretim ortamında kapalıdır.",
    en: "This endpoint is disabled in production.",
  },
  "api.twin.invalidAsOf": {
    tr: "asOf geçerli bir ISO zaman damgası olmalı.",
    en: "asOf must be a valid ISO timestamp.",
  },
  "api.forecast.labelTooLong": { tr: "Etiket çok uzun.", en: "The label is too long." },
  "api.forecast.invalidScope": { tr: "Geçersiz seri kapsamı.", en: "Invalid series scope." },
  "api.costPressure.invalidParams": { tr: "Geçersiz maliyet baskısı parametresi.", en: "Invalid cost-pressure parameter." },
  "api.costPressure.unknownSource": { tr: "Bağlantı bulunamadı.", en: "Connection not found." },
  "api.kpiMerge.invalid": { tr: "Birleştirme sözleşmesi geçersiz.", en: "The merge contract is invalid." },
  "api.kpiMerge.tooFewSources": { tr: "Birleştirme için en az iki farklı konnektör gerekir.", en: "At least two different connectors are required to merge." },
  "api.kpiMerge.unknownConfig": { tr: "Konnektörlerden en az biri bu kuruma ait değil.", en: "At least one connector does not belong to this organization." },
  "api.kpiMerge.notFound": { tr: "Bu KPI için birleştirme sözleşmesi yok.", en: "No merge contract exists for this KPI." },
  "api.integration.authorizationRequired": {
    tr: "Yetki gerekli: kurumsal oturum ya da read:advisors kapsamlı API anahtarı.",
    en: "Authorization required: an organization session or an API key with the read:advisors scope.",
  },
  "api.integration.advisorRequired": {
    tr: "timeline için advisor parametresi gerekli.",
    en: "The advisor parameter is required for the timeline.",
  },
  "api.webhook.invalidJson": { tr: "Gövde geçerli JSON değil.", en: "The body is not valid JSON." },
  "api.webhook.emptyPayload": { tr: "payload boş olamaz.", en: "payload cannot be empty." },
  "actions.title": { tr: "Kararların", en: "Execution" },
  "actions.exportCsv": { tr: "CSV indir", en: "Download CSV" },
  "actions.subtitle": {
    tr: "Her aksiyon bir karara bağlıdır. İlerlemeyi güncelleyin, tamamlanınca gerçekleşen sonucu ve dersi kaydedin.",
    en: "Every action is tied to a decision. Update progress, then record the actual outcome and lesson when complete.",
  },
  "actions.empty": {
    tr: "Henüz aksiyon yok. Karar Merkezi'nde bir öneriyi kabul edin — onaylanan karar burada hesap verebilir bir aksiyona dönüşür.",
    en: "No actions yet. Accept a recommendation in the Decision Center — an approved decision becomes an accountable action here.",
  },
  "actions.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "actions.unauthorized": {
    tr: "Bu sayfa kurumsal oturum gerektirir. Lütfen giriş yapın.",
    en: "This page requires an enterprise session. Please sign in.",
  },
  "actions.forbidden": {
    tr: "Bu deneme durumunu görüntüleme izniniz yok.",
    en: "You do not have permission to view this attempt status.",
  },
  "actions.notFound": {
    tr: "Yürütme hazırlığı bulunamadı.",
    en: "Execution preparation was not found.",
  },
  "actions.loadFailed": { tr: "Aksiyonlar yüklenemedi.", en: "Actions could not be loaded." },
  "actions.updateFailed": { tr: "Aksiyon güncellenemedi.", en: "Action could not be updated." },
  "actions.overdueBadge": { tr: "Vadesi geçti", en: "Overdue" },
  "actions.days": { tr: "gün", en: "days" },
  "actions.owner": { tr: "Sorumlu", en: "Owner" },
  "actions.due": { tr: "Son tarih", en: "Due date" },
  "actions.notSpecified": { tr: "belirlenmedi", en: "not specified" },
  "actions.originDecision": { tr: "Köken karar", en: "Origin decision" },
  "actions.decisionState": { tr: "Karar durumu", en: "Decision state" },
  "actions.executionEvents": { tr: "yürütme olayı", en: "execution events" },
  "actions.lastEvent": { tr: "Son olay", en: "Last event" },
  "actions.relatedRisk": { tr: "İlgili risk", en: "Related risk" },
  "actions.noRiskReference": { tr: "risk referansı yok", en: "no risk reference" },
  "actions.progressNote": { tr: "İlerleme notu…", en: "Progress note…" },
  "actions.startProgress": { tr: "Yürütmeye al", en: "Start execution" },
  "actions.markDone": { tr: "Tamamlandı işaretle", en: "Mark done" },
  "actions.cancel": { tr: "İptal et", en: "Cancel action" },
  "actions.saveNote": { tr: "Notu kaydet", en: "Save note" },
  "actions.closeOutcome": { tr: "Sonuç formunu kapat", en: "Close outcome form" },
  "actions.saveOutcome": { tr: "Sonuç & ders kaydet", en: "Record outcome & lesson" },
  "actions.addAnotherOutcome": { tr: "Yeni ölçüm ekle", en: "Add another measurement" },
  "actions.latestOutcomeHeading": { tr: "Son kaydedilen sonuç", en: "Latest recorded outcome" },
  "actions.latestOutcomeMeta": {
    tr: "{actor} tarafından {date} tarihinde kaydedildi",
    en: "Recorded by {actor} on {date}",
  },
  "actions.outcomeHistory": { tr: "Sonuç geçmişi", en: "Outcome history" },
  "actions.hideOutcomeHistory": { tr: "Geçmişi gizle", en: "Hide history" },
  "actions.outcomeHistoryHint": {
    tr: "Bu karar için kaydedilen tüm ölçümler, yeniden eskiye.",
    en: "Every measurement recorded for this decision, newest first.",
  },
  "actions.outcomeHistoryCount": { tr: "{count} kayıt", en: "{count} records" },
  "actions.outcomeHistoryTruncated": {
    tr: "En yeni {limit} kayıt gösteriliyor; daha eski ölçümler var.",
    en: "Showing the newest {limit} records; older measurements exist.",
  },
  "actions.outcomeHistoryLoadFailed": {
    tr: "Sonuç geçmişi yüklenemedi.",
    en: "Outcome history could not be loaded.",
  },
  "actions.lessonHeading": { tr: "Kurumsal ders", en: "Institutional lesson" },
  "actions.closePreparation": { tr: "Hazırlığı kapat", en: "Close preparation" },
  "actions.executePrep": { tr: "Yürütme hazırlığı", en: "Execution preparation" },
  "actions.summaryHeading": { tr: "Yönetici özeti", en: "Executive summary" },
  "actions.filterLabel": { tr: "Aksiyon filtresi", en: "Action filter" },
  "actions.filterAll": { tr: "Tümü", en: "All" },
  "actions.filterOverdue": { tr: "Geciken", en: "Overdue" },
  "actions.filterEmpty": {
    tr: "Bu filtrede aksiyon yok.",
    en: "No actions in this filter.",
  },
  "actions.openWork": { tr: "Açık iş", en: "Open work" },
  "actions.completedWork": { tr: "Tamamlanan iş", en: "Completed work" },
  "actions.statusOpen": { tr: "Açık", en: "Open" },
  "actions.statusInProgress": { tr: "Yürütülüyor", en: "In progress" },
  "actions.statusDone": { tr: "Tamamlandı", en: "Completed" },
  "actions.statusCancelled": { tr: "İptal", en: "Cancelled" },
  "actions.hintNotStarted": { tr: "Henüz başlamadı", en: "Not started yet" },
  "actions.hintInProgress": { tr: "Devam ediyor", en: "In progress" },
  "actions.hintDone": { tr: "Tamamlanan iş", en: "Completed work" },
  "actions.hintCancelled": { tr: "İptal edilen iş", en: "Cancelled work" },
  "actions.summarySr": {
    tr: "Açık iş, açık ve yürütülmekte olan aksiyonların toplamıdır; tamamlanan iş yalnızca tamamlandı durumundaki aksiyonları kapsar.",
    en: "Open work is the total of open and in-progress actions; completed work includes only actions in the completed state.",
  },
  "actions.decisionDraft": { tr: "Taslak", en: "Draft" },
  "actions.decisionUnderReview": { tr: "İnceleniyor", en: "Under review" },
  "actions.decisionAwaitingApproval": { tr: "Onay bekliyor", en: "Awaiting approval" },
  "actions.decisionApproved": { tr: "Onaylandı", en: "Approved" },
  "actions.decisionRejected": { tr: "Reddedildi", en: "Rejected" },
  "actions.decisionInExecution": { tr: "Yürütmede", en: "In execution" },
  "actions.decisionCompleted": { tr: "Tamamlandı", en: "Completed" },
  "actions.decisionOutcomeReview": { tr: "Sonuç incelemesi", en: "Outcome review" },
  "actions.decisionClosed": { tr: "Kapandı", en: "Closed" },
  "actions.prepLoadFailed": {
    tr: "Yürütme hazırlıkları yüklenemedi.",
    en: "Execution preparations could not be loaded.",
  },
  "actions.prepCreateFailed": {
    tr: "Yürütme hazırlığı oluşturulamadı.",
    en: "Execution preparation could not be created.",
  },
  "actions.prepNeedsOwnerDue": {
    tr: "Önce aksiyona bir sorumlu ve bitiş tarihi atayın.",
    en: "Assign an action owner and due date before preparing execution.",
  },
  "actions.prepApproveFailed": {
    tr: "Yürütme hazırlığı onaylanamadı.",
    en: "Execution preparation could not be approved.",
  },
  "actions.prepDescription": {
    tr: "Bu adım dış sistemde işlem yapmaz. Yalnızca insan onaylı, idempotent niyet kaydı oluşturur.",
    en: "This step does not act on external systems. It only creates a human-approved, idempotent intent record.",
  },
  "actions.editPlan": { tr: "Planı düzenle", en: "Edit plan" },
  "actions.closePlan": { tr: "Planı kapat", en: "Close plan" },
  "actions.savePlan": { tr: "Sorumlu ve tarihi kaydet", en: "Save owner and due date" },
  "actions.planSaveFailed": { tr: "Aksiyon planı kaydedilemedi.", en: "Action plan could not be saved." },
  "actions.planNeedsBoth": { tr: "Sorumlu ve bitiş tarihi birlikte gerekli.", en: "Both an owner and due date are required." },
  "actions.modeManual": { tr: "Manuel", en: "Manual" },
  "actions.modeSystem": { tr: "Sistem", en: "System" },
  "actions.targetSystemPlaceholder": {
    tr: "Hedef sistem (opsiyonel, ör. ERP)",
    en: "Target system (optional, e.g. ERP)",
  },
  "actions.summaryPlaceholder": {
    tr: "Ne yapılacak? (dış çağrı yapılmayacak)",
    en: "What will be done? (no external call will be made)",
  },
  "actions.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "actions.savePreparation": { tr: "Hazırlığı kaydet", en: "Save preparation" },
  "actions.intentPrepared": { tr: "Onay bekliyor", en: "Awaiting approval" },
  "actions.intentApproved": { tr: "Onaylandı", en: "Approved" },
  "actions.intentCancelled": { tr: "İptal", en: "Cancelled" },
  "actions.approvedBy": { tr: "onay", en: "approved by" },
  "actions.approveHuman": { tr: "İnsan onayı ver", en: "Approve as human" },
  "actions.outcomeRequired": { tr: "Sonuç açıklaması gerekli.", en: "Outcome description is required." },
  "actions.outcomeSaveFailed": { tr: "Sonuç kaydedilemedi.", en: "Outcome could not be saved." },
  "actions.measureWithKpi": { tr: "KPI ile ölç ve kaydet", en: "Measure with KPI and save" },
  "actions.measureWithKpiHint": {
    tr: "Eylem öncesi ve sonrası aynı KPI'nın gerçek gözlemleri karşılaştırılır; eksik gözlem veya belirsiz yön varsa kayıt yapılmaz. Sonuç, gözlenen değişimdir; nedensel etki iddiası değildir.",
    en: "Compares real observations of the same KPI before and after the action; saves nothing when observations or direction are insufficient. The result is an observed change, not a causal claim.",
  },
  "actions.measuring": { tr: "KPI ölçülüyor…", en: "Measuring KPI…" },
  "actions.outcomeHeading": { tr: "Gerçekleşen sonuç", en: "Actual outcome" },
  "actions.outcomeImproved": { tr: "İyileşti", en: "Improved" },
  "actions.outcomeUnchanged": { tr: "Değişmedi", en: "Unchanged" },
  "actions.outcomeWorsened": { tr: "Kötüleşti", en: "Worsened" },
  "actions.outcomeNotePlaceholder": {
    tr: "Ne oldu? (ör. rötar 34 dk yerine 12 dk)",
    en: "What happened? (e.g. delay fell from 34 min to 12 min)",
  },
  "actions.lessonPlaceholder": {
    tr: "Kurumsal ders (opsiyonel — sonraki analizlere beslenir)",
    en: "Institutional lesson (optional — feeds later analyses)",
  },
  "actions.saveOutcomeFull": { tr: "Sonucu ve dersi kaydet", en: "Save outcome and lesson" },
  "actions.expectedImpact": {
    tr: "Beklenen etki: {value} {currency}",
    en: "Expected impact: {value} {currency}",
  },
  "actions.expectedImpactBasis": {
    tr: "Dayanak: {basis}",
    en: "Basis: {basis}",
  },
  "actions.actualImpactHint": {
    tr: "Finansal etki isteğe bağlıdır. Girerseniz karar defterindeki beklenen–gerçekleşen farkı hesaplanır; boş alanlar sessizce atılmaz, birlikte doğrulanır.",
    en: "Financial impact is optional. If entered, the decision ledger computes expected-vs-actual variance; partial input is never silently discarded.",
  },
  "actions.actualImpactHeading": {
    tr: "Gerçekleşen finansal etki (opsiyonel)",
    en: "Actual financial impact (optional)",
  },
  "actions.actualImpactRecorded": {
    tr: "Gerçekleşen finansal etki",
    en: "Actual financial impact",
  },
  "actions.actualImpactAmount": { tr: "Gerçekleşen tutar", en: "Actual amount" },
  "actions.actualImpactCurrency": { tr: "Para birimi (ISO)", en: "Currency (ISO)" },
  "actions.actualImpactStart": { tr: "Ölçüm başlangıcı", en: "Measurement start" },
  "actions.actualImpactEnd": { tr: "Ölçüm bitişi", en: "Measurement end" },
  "actions.actualImpactEvidence": { tr: "Kanıt", en: "Evidence" },
  "actions.actualImpactEvidencePlaceholder": {
    tr: "Finans raporu, mutabakat no veya ölçüm kaynağı (opsiyonel)",
    en: "Finance report, reconciliation ID or measurement source (optional)",
  },
  "actions.actualImpactAmountRequired": {
    tr: "Finansal etki alanlarından biri dolduruldu; gerçekleşen tutar zorunlu.",
    en: "A financial-impact field was filled; the actual amount is required.",
  },
  "actions.actualImpactAmountInvalid": {
    tr: "Gerçekleşen tutar geçerli ve desteklenen aralıkta bir sayı olmalı.",
    en: "Actual amount must be a valid number within the supported range.",
  },
  "actions.actualImpactCurrencyInvalid": {
    tr: "Para birimi üç büyük harfli ISO kodu olmalı (ör. TRY, USD).",
    en: "Currency must be a three-letter uppercase ISO code (e.g. TRY, USD).",
  },
  "actions.actualImpactStartInvalid": {
    tr: "Ölçüm başlangıcı geçerli bir tarih olmalı.",
    en: "Measurement start must be a valid date.",
  },
  "actions.actualImpactEndInvalid": {
    tr: "Ölçüm bitişi geçerli bir tarih olmalı.",
    en: "Measurement end must be a valid date.",
  },
  "actions.actualImpactRangeInvalid": {
    tr: "Ölçüm bitişi başlangıçtan önce olamaz.",
    en: "Measurement end cannot be before the start.",
  },
  "actions.actualImpactEvidenceTooLong": {
    tr: "Kanıt açıklaması 5.000 karakteri aşamaz.",
    en: "Evidence cannot exceed 5,000 characters.",
  },
  "actions.variancePreview": {
    tr: "Beklenen etkiye göre fark: {value} {currency} ({percent}%)",
    en: "Variance from expected impact: {value} {currency} ({percent}%)",
  },
  "actions.variancePreviewNoPercent": {
    tr: "Beklenen etkiye göre fark: {value} {currency}",
    en: "Variance from expected impact: {value} {currency}",
  },
  "actions.varianceCurrencyMismatch": {
    tr: "Beklenen etki {expected}. Fark hesaplamak için gerçekleşen tutarı aynı para biriminde girin; para birimleri toplanmaz.",
    en: "Expected impact is in {expected}. Use the same currency for the actual amount to calculate variance; currencies are never combined.",
  },
  "actions.attemptStatus": { tr: "Adaptör denemesi", en: "Adapter attempt" },
  "actions.attemptLoading": { tr: "Deneme durumu yükleniyor…", en: "Loading attempt status…" },
  "actions.attemptNone": {
    tr: "Henüz adaptör denemesi yok. Bu kayıt yalnızca yürütme hazırlığıdır.",
    en: "No adapter attempt yet. This record is only an execution preparation.",
  },
  "actions.attemptUnreadable": { tr: "Deneme durumu okunamadı.", en: "Attempt status could not be read." },
  "actions.attemptLoadFailed": { tr: "Deneme durumu yüklenemedi.", en: "Attempt status could not be loaded." },
  "actions.attemptLoadFailedHttp": {
    tr: "Deneme durumu yüklenemedi (HTTP {status}).",
    en: "Attempt status could not be loaded (HTTP {status}).",
  },
  "actions.pending": { tr: "Sürüyor", en: "In progress" },
  "actions.succeeded": { tr: "Başarılı", en: "Succeeded" },
  "actions.failed": { tr: "Başarısız", en: "Failed" },
  "actions.notAvailable": { tr: "henüz yok", en: "not yet" },
  "actions.startedAt": { tr: "Başlangıç", en: "Started" },
  "actions.finishedAt": { tr: "Bitiş", en: "Finished" },
  "actions.noResultYet": { tr: "Sonuç henüz kaydedilmedi.", en: "No result has been recorded yet." },
  "actions.providerHttp": { tr: "Sağlayıcı HTTP", en: "Provider HTTP" },
  "actions.providerResponse": { tr: "Sağlayıcı yanıtı", en: "Provider response" },
  "actions.reference": { tr: "Referans", en: "Reference" },
  "actions.errorCode": { tr: "Hata kodu", en: "Error code" },
  "actions.executionError": { tr: "Yürütme hatası", en: "Execution error" },
  "connectors.subtitle": {
    tr: "Genel REST/OData adaptörüyle ERP/CRM uçlarını bağlayın: alan eşlemesi, sayfalama, artımlı checkpoint ve otomatik yeniden deneme. Kimlik bilgileri yalnızca sunucu ortam değişkenlerinden okunur.",
    en: "Connect ERP/CRM endpoints through the generic REST/OData adapter: field mapping, pagination, incremental checkpoints and automatic retries. Credentials are read only from server environment variables.",
  },
  "connectors.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "connectors.loadFailed": { tr: "Yüklenemedi.", en: "Could not load." },
  "connectors.loadFailedHttp": {
    tr: "Yüklenemedi (HTTP {status}).",
    en: "Could not load (HTTP {status}).",
  },
  "connectors.catalogHeading": { tr: "Konnektör kataloğu", en: "Connector catalog" },
  "connectors.statusReady": { tr: "Hazır", en: "Ready" },
  "connectors.statusRequiresCredentials": {
    tr: "Kimlik bilgisi gerekir",
    en: "Requires credentials",
  },
  "connectors.statusPlanned": { tr: "Planlı", en: "Planned" },
  "connectors.newConnection": { tr: "Yeni bağlantı", en: "New connection" },
  "connectors.connectionName": { tr: "Bağlantı adı", en: "Connection name" },
  "connectors.baseUrlPlaceholder": { tr: "https://api.sirket.com", en: "https://api.company.com" },
  "connectors.apiPathPlaceholder": { tr: "/v1/customers", en: "/v1/customers" },
  "connectors.entityCustomer": { tr: "Müşteri", en: "Customer" },
  "connectors.entitySupplier": { tr: "Tedarikçi", en: "Supplier" },
  "connectors.entityEmployee": { tr: "Çalışan", en: "Employee" },
  "connectors.entityProduct": { tr: "Ürün", en: "Product" },
  "connectors.entityOrder": { tr: "Sipariş", en: "Order" },
  "connectors.entityInvoice": { tr: "Fatura", en: "Invoice" },
  "connectors.entityPayment": { tr: "Ödeme", en: "Payment" },
  "connectors.entityAccount": { tr: "Hesap", en: "Account" },
  "connectors.entityProject": { tr: "Proje", en: "Project" },
  "connectors.entityInventory": { tr: "Envanter", en: "Inventory" },
  "connectors.entityOrderLine": { tr: "Sipariş satırı", en: "Order line" },
  "connectors.entityProductionRun": { tr: "Üretim çalışması", en: "Production run" },
  "connectors.entityResourceUsage": { tr: "Kapasite kullanımı", en: "Resource usage" },
  "connectors.entityShipment": { tr: "Sevkiyat", en: "Shipment" },
  "connectors.entityAssetFailure": { tr: "Ekipman arızası", en: "Asset failure" },
  "connectors.entityCashMovement": { tr: "Nakit hareketi", en: "Cash movement" },
  "connectors.entityShift": { tr: "Vardiya", en: "Shift" },
  "connectors.entityMeasurement": { tr: "Ölçüm", en: "Measurement" },
  "connectors.entityZoneBalance": { tr: "Bölge su dengesi", en: "Zone water balance" },
  "connectors.entityPriceHistory": { tr: "Fiyat/maliyet geçmişi", en: "Price/cost history" },
  "connectors.entityEvent": { tr: "Olay", en: "Event" },
  "connectors.entityProductionBatch": { tr: "Üretim partisi (gıda)", en: "Production batch (food)" },
  "connectors.entityTrip": { tr: "Sefer / rota", en: "Trip / route" },
  "connectors.entityFlightLeg": { tr: "Uçuş bacağı", en: "Flight leg" },
  "connectors.entityAircraftTurnaround": { tr: "Uçak yer dönüşü", en: "Aircraft turnaround" },
  "connectors.entityCareUnitPeriod": { tr: "Sağlık birimi dönem özeti (anonim)", en: "Care unit period summary (anonymous)" },
  "connectors.entityServiceRequest": { tr: "Hizmet talebi / başvuru", en: "Service request / application" },
  "connectors.entityProcurementProcess": { tr: "Satın alma süreci", en: "Procurement process" },
  "connectors.entityBudgetLine": { tr: "Bütçe gerçekleşme satırı", en: "Budget execution line" },
  "connectors.authNone": { tr: "Kimlik yok", en: "No authentication" },
  "connectors.authBearer": { tr: "Bearer token", en: "Bearer token" },
  "connectors.authApiKey": { tr: "API key", en: "API key" },
  "connectors.authBasic": { tr: "Basic", en: "Basic" },
  "connectors.authOAuth2": {
    tr: "OAuth2 client credentials",
    en: "OAuth2 client credentials",
  },
  "connectors.secretOAuthPlaceholder": {
    tr: "İstemci sırrı ortam değişkeni",
    en: "Client secret environment variable",
  },
  "connectors.secretEnvPlaceholder": {
    tr: "Ortam değişkeni (ör. CRM_TOKEN)",
    en: "Environment variable (e.g. CRM_TOKEN)",
  },
  "connectors.oauthClientIdPlaceholder": {
    tr: "İstemci kimliği ortam değişkeni",
    en: "Client ID environment variable",
  },
  "connectors.oauthScopePlaceholder": { tr: "Scope (isteğe bağlı)", en: "Scope (optional)" },
  "connectors.idFieldPlaceholder": { tr: "Kimlik alanı (id)", en: "ID field (id)" },
  "connectors.recordsPathPlaceholder": { tr: "Kayıt yolu (data)", en: "Records path (data)" },
  "connectors.sqlConnectionEnvLabel": { tr: "Bağlantı adresi ortam değişkeni adı", en: "Connection string environment variable name" },
  "connectors.sqlQueryLabel": { tr: "Salt-okunur SQL sorgusu", en: "Read-only SQL query" },
  "connectors.sqlCheckpointHelp": { tr: "Artımlı senkron: PostgreSQL $1, SQL Server @p1, MySQL ? parametresi. Sorgu şablonunu buna göre yaz.", en: "Incremental sync: PostgreSQL $1, SQL Server @p1, MySQL ? parameter. Write the query template accordingly." },
  "connectors.sqlSecurityHelp": { tr: "Bağlantı bilgisi ABYS veritabanına kaydedilmez; yalnızca ortam değişkeni adı saklanır. SQL Server için SELECT-only kullanıcı zorunlu; diğerlerinde de SELECT-only hesap kullanın. En fazla 5.000 satır okunur.", en: "Connection details are not stored in the ABYS database; only the environment variable name is saved. A SELECT-only user is required for SQL Server; use a SELECT-only account for the others too. At most 5,000 rows are read." },
  "connectors.soapNote": { tr: "Yalnızca HTTPS. Uç noktanın tam host:port değeri ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS içinde izinli olmalı. Operasyon salt-okunur olmalı (Get/List/Query… ile başlar, yazma fiili içermez). Tam WSDL içe aktarma yoktur; yalnızca alan ön doldurma için sınırlı WSDL 1.1 keşfi (document/literal wrapped) vardır. WS-Security'den yalnızca UsernameToken PasswordDigest desteklenir (XML Signature, şifreleme, SAML yok). Sayfalama isteğe bağlıdır (sayfa numarası veya imleç; en fazla 100 sayfa); bağlantı testi yalnızca ilk sayfayı okur. Kimlik bilgisi girilmez; yalnızca ortam değişkeni adı saklanır.", en: "HTTPS only. The endpoint's exact host:port must be allowed in ABYS_SOAP_CONNECTOR_ALLOWED_HOSTS. The operation must be read-only (starts with Get/List/Query…, no write verb). There is no full WSDL import; only a bounded WSDL 1.1 discovery (document/literal wrapped) prefills fields. Of WS-Security only UsernameToken PasswordDigest is supported (no XML Signature, encryption or SAML). Pagination is optional (page number or cursor; at most 100 pages); the connection test reads only the first page. No credential is entered; only the environment variable name is stored." },
  "connectors.soapEndpointLabel": { tr: "SOAP uç noktası (HTTPS)", en: "SOAP endpoint (HTTPS)" },
  "connectors.soapVersionLabel": { tr: "SOAP sürümü", en: "SOAP version" },
  "connectors.soapActionLabel": { tr: "SOAPAction", en: "SOAPAction" },
  "connectors.soapActionPlaceholder": { tr: "SOAPAction (isteğe bağlı)", en: "SOAPAction (optional)" },
  "connectors.soapOperationLabel": { tr: "Okuma operasyonu", en: "Read operation" },
  "connectors.soapOperationPlaceholder": { tr: "Operasyon (ör. GetCustomers)", en: "Operation (e.g. GetCustomers)" },
  "connectors.soapNamespaceLabel": { tr: "Operasyon namespace'i", en: "Operation namespace" },
  "connectors.soapResponseElementLabel": { tr: "Yanıt öğesi", en: "Response element" },
  "connectors.soapResponseElementPlaceholder": { tr: "Yanıt öğesi (varsayılan: OperasyonResponse)", en: "Response element (default: OperationResponse)" },
  "connectors.soapRecordsPathLabel": { tr: "Kayıt yolu", en: "Records path" },
  "connectors.soapRecordsPathPlaceholder": { tr: "Kayıt yolu (ör. Customers.Customer)", en: "Records path (e.g. Customers.Customer)" },
  "connectors.soapAuthLabel": { tr: "Kimlik doğrulama", en: "Authentication" },
  "connectors.soapAuthBasic": { tr: "Basic (ortam değişkeni: kullanıcı:parola)", en: "Basic (environment variable: user:password)" },
  "connectors.soapAuthApiKey": { tr: "API anahtarı (X-* başlığı)", en: "API key (X-* header)" },
  "connectors.soapSecretEnvLabel": { tr: "Kimlik ortam değişkeni adı", en: "Credential environment variable name" },
  "connectors.soapApiKeyHeaderLabel": { tr: "API anahtarı başlığı (X-*)", en: "API key header (X-*)" },
  "connectors.soapUpdatedSinceLabel": { tr: "Artımlı senkron parametresi", en: "Incremental sync parameter" },
  "connectors.soapUpdatedSincePlaceholder": { tr: "Artımlı parametre (isteğe bağlı, ör. ChangedSince)", en: "Incremental parameter (optional, e.g. ChangedSince)" },
  "connectors.soapMaxRecordsLabel": { tr: "En fazla kayıt", en: "Maximum records" },
  "connectors.soapMaxRecordsPlaceholder": { tr: "En fazla kayıt (varsayılan 5000)", en: "Maximum records (default 5000)" },
  "connectors.soapParametersLabel": { tr: "Sabit operasyon parametreleri (JSON: ad → metin)", en: "Fixed operation parameters (JSON: name → text)" },
  "connectors.soapParametersJsonInvalid": { tr: "SOAP parametreleri geçerli bir JSON nesnesi olmalı ve tüm değerler metin olmalı.", en: "SOAP parameters must be a valid JSON object with text values only." },
  "connectors.soapMaxRecordsInvalid": { tr: "En fazla kayıt pozitif bir tam sayı olmalı.", en: "Maximum records must be a positive integer." },
  "connectors.soapPaginationLabel": { tr: "Sayfalama", en: "Pagination" },
  "connectors.soapPaginationNone": { tr: "Sayfalama yok", en: "No pagination" },
  "connectors.soapPaginationPage": { tr: "Sayfa numarası", en: "Page number" },
  "connectors.soapPaginationCursor": { tr: "İmleç (cursor)", en: "Cursor" },
  "connectors.soapPageParamLabel": { tr: "Sayfa parametresi", en: "Page parameter" },
  "connectors.soapPageSizeParamLabel": { tr: "Sayfa boyutu parametresi (isteğe bağlı)", en: "Page size parameter (optional)" },
  "connectors.soapPageSizeLabel": { tr: "Sayfa boyutu", en: "Page size" },
  "connectors.soapCursorParamLabel": { tr: "İmleç parametresi", en: "Cursor parameter" },
  "connectors.soapCursorPathLabel": { tr: "Yanıttaki imleç yolu", en: "Cursor path in response" },
  "connectors.soapMaxPagesLabel": { tr: "En fazla sayfa", en: "Maximum pages" },
  "connectors.soapPageSizeInvalid": { tr: "Sayfa boyutu 1–1000 arasında tam sayı olmalı.", en: "Page size must be an integer between 1 and 1000." },
  "connectors.soapMaxPagesInvalid": { tr: "En fazla sayfa 1–100 arasında tam sayı olmalı.", en: "Maximum pages must be an integer between 1 and 100." },
  "connectors.wsdlUrlLabel": { tr: "WSDL adresi (HTTPS)", en: "Wsdl URL (https)" },
  "connectors.wsdlDiscover": { tr: "WSDL'den keşfet", en: "Discover from WSDL" },
  "connectors.wsdlDiscovering": { tr: "WSDL okunuyor…", en: "Reading WSDL…" },
  "connectors.wsdlEndpointChoiceLabel": { tr: "Servis / port", en: "Service / port" },
  "connectors.wsdlEndpointChoicePlaceholder": { tr: "Servis/port seçin", en: "Select a service/port" },
  "connectors.wsdlOperationLabel": { tr: "Keşfedilen okuma operasyonu", en: "Discovered read operation" },
  "connectors.wsdlOperationPlaceholder": { tr: "Operasyon seçin", en: "Select an operation" },
  "connectors.wsdlNote": { tr: "Yalnızca WSDL 1.1, SOAP 1.1/1.2, document/literal wrapped ve salt-okunur operasyonlar. wsdl:import, xsd:import/include, WS-Policy, SOAP başlıkları, rpc/encoded, MTOM ve WSDL 2.0 reddedilir. WSDL adresi ve içeriği saklanmaz; varlık, kimlik alanı ve alan eşlemesi elle girilir.", en: "WSDL 1.1, SOAP 1.1/1.2, document/literal wrapped and read-only operations only. wsdl:import, xsd:import/include, WS-Policy, SOAP headers, rpc/encoded, MTOM and WSDL 2.0 are rejected. The WSDL URL and content are not stored; entity, ID field and field mapping are entered manually." },
  "connectors.wsdlFilled": { tr: "Alanlar WSDL'den dolduruldu: {operation}.", en: "Fields filled from WSDL: {operation}." },
  "connectors.wsdlRecordsPathManual": { tr: "Kayıt yolu şemadan güvenle çıkarılamadı; kayıt yolunu elle girin.", en: "The records path could not be inferred safely from the schema; enter the records path manually." },
  "connectors.wsdlUnqualified": { tr: "Şema elementFormDefault=qualified değil; sabit parametreler bu servisle uyumsuz olabilir.", en: "The schema is not elementFormDefault=qualified; fixed parameters may be incompatible with this service." },
  "connectors.wsdlSkipped": { tr: "{count} operasyon atlandı (yazma, wrapped olmayan veya desteklenmeyen).", en: "{count} operations skipped (write, not wrapped or unsupported)." },
  "connectors.wsdlUrlRequired": { tr: "WSDL adresi gerekli.", en: "WSDL URL is required." },
  "connectors.soapWsseLabel": { tr: "WS-Security", en: "WS-Security" },
  "connectors.soapWsseNone": { tr: "WS-Security yok", en: "No WS-Security" },
  "connectors.soapWsseDigest": { tr: "UsernameToken PasswordDigest", en: "UsernameToken PasswordDigest" },
  "connectors.soapWsseUsernameEnvLabel": { tr: "WS-Security kullanıcı adı ortam değişkeni adı", en: "WS-Security username environment variable name" },
  "connectors.soapWssePasswordEnvLabel": { tr: "WS-Security parola ortam değişkeni adı", en: "WS-Security password environment variable name" },
  "connectors.soapWsseNote": { tr: "Yalnızca OASIS UsernameToken PasswordDigest (her istekte taze Nonce + Created). PasswordText, XML Signature, şifreleme ve SAML desteklenmez. Kimlik Authorization başlığıyla taşınmaz: kimlik doğrulama 'Kimlik yok' veya 'API anahtarı' (ağ geçidi) olmalı.", en: "OASIS UsernameToken PasswordDigest only (fresh Nonce + Created on every request). PasswordText, XML Signature, encryption and SAML are not supported. The identity is not sent in the Authorization header: authentication must be 'None' or 'API key' (gateway)." },
  "connectors.soapWsseAuthConflict": { tr: "WS-Security UsernameToken, Basic veya Bearer kimlik doğrulamasıyla birlikte kullanılamaz; 'Kimlik yok' veya 'API anahtarı' seçin.", en: "WS-Security UsernameToken cannot be combined with Basic or Bearer authentication; choose 'None' or 'API key'." },
  "connectors.updatedAtFieldPlaceholder": {
    tr: "Güncelleme zamanı alanı",
    en: "Updated-at field",
  },
  "connectors.paginationPage": { tr: "Sayfa numaralı", en: "Page-based" },
  "connectors.paginationNone": { tr: "Tek sayfa", en: "Single page" },
  "connectors.paginationNextLink": { tr: "Sunucu bağlantısı (OData nextLink)", en: "Server link (OData nextLink)" },
  "connectors.nextLinkPathAria": { tr: "Sonraki sayfa bağlantısının yanıt yolu", en: "Response path of the next-page link" },
  "connectors.fieldMapLabel": {
    tr: "Alan eşlemesi (kanonik alan → kaynak yol, JSON)",
    en: "Field mapping (canonical field → source path, JSON)",
  },
  "connectors.kpiFieldMapLabel": {
    tr: "KPI eşlemesi (kanonik sayısal alan → KPI etiketi, JSON)",
    en: "KPI mapping (canonical numeric field → KPI label, JSON)",
  },
  "connectors.computedKpiMapLabel": {
    tr: "Hesaplanan KPI (kpiId veya packId:kpiId → etiket, JSON)",
    en: "Computed KPI (kpiId or packId:kpiId → label, JSON)",
  },
  "connectors.computedKpiMapHelp": {
    tr: "Hesaplanacak paket KPI anahtarını (paket:kpi_id) gerçek görünen etiketle eşleyin. Gerekli kaynak alanların tamamı alan eşlemesinde bulunmalıdır.",
    en: "Map a package KPI key (pack:kpi_id) to its display label. Every required source field must exist in the field mapping.",
  },
  "connectors.computedKpiPlaceholder": {
    tr: '{ "manufacturing:first_pass_yield": "İlk Geçiş Verimi" }',
    en: '{ "manufacturing:first_pass_yield": "First Pass Yield" }',
  },
  "connectors.kpiObservedAtPlaceholder": {
    tr: "KPI gözlem zamanı alanı",
    en: "KPI observation-time field",
  },
  "connectors.eventTypePlaceholder": { tr: "Olay türü alanı", en: "Event type field" },
  "connectors.eventSubjectPlaceholder": { tr: "Olay öznesi alanı", en: "Event subject field" },
  "connectors.eventTimePlaceholder": { tr: "Olay zamanı alanı", en: "Event time field" },
  "connectors.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "connectors.saveConnection": { tr: "Bağlantıyı kaydet", en: "Save connection" },
  "connectors.selectConnectorFirst": {
    tr: "Önce bir konnektör türü seçin.",
    en: "Select a connector type first.",
  },
  "connectors.fieldMapJsonInvalid": {
    tr: "Alan eşlemesi geçerli JSON olmalı.",
    en: "Field mapping must be valid JSON.",
  },
  "connectors.kpiFieldMapJsonInvalid": {
    tr: "KPI eşlemesi geçerli JSON olmalı.",
    en: "KPI mapping must be valid JSON.",
  },
  "connectors.computedKpiMapJsonInvalid": {
    tr: "Hesaplanan KPI eşlemesi geçerli JSON olmalı.",
    en: "Computed KPI mapping must be valid JSON.",
  },
  "connectors.defaultConnectorName": { tr: "Konnektör", en: "Connector" },
  "connectors.saveFailed": { tr: "Kaydetme başarısız.", en: "Save failed." },
  "connectors.saveFailedHttp": {
    tr: "Kaydetme başarısız (HTTP {status}).",
    en: "Save failed (HTTP {status}).",
  },
  "connectors.connectionCreated": { tr: "Konnektör tanımlandı.", en: "Connector created." },
  "connectors.syncFailed": { tr: "Senkron başarısız.", en: "Sync failed." },
  "connectors.syncFailedHttp": {
    tr: "Senkron başarısız (HTTP {status}).",
    en: "Sync failed (HTTP {status}).",
  },
  "connectors.syncSummary": {
    tr: "Senkron tamam: {fetched} okundu, {canonicalized} kanonikleştirildi, {kpi} KPI gözlemi ({computed} hesaplanan), {events} süreç olayı, {skipped} atlandı, {quarantined} karantinaya alındı, {warnings} uyarı.",
    en: "Sync complete: {fetched} read, {canonicalized} canonicalized, {kpi} KPI observations ({computed} computed), {events} process events, {skipped} skipped, {quarantined} quarantined, {warnings} warnings.",
  },
  "connectors.intelligenceGenerated": {
    tr: "KPI zekâsı: {signals} yeni sinyal, {cases} yeni karar taslağı.",
    en: "KPI intelligence: {signals} new signals, {cases} new decision drafts.",
  },
  "connectors.intelligenceSkipped": {
    tr: "KPI zekâsı atlandı; yeni KPI gözlemi yok.",
    en: "KPI intelligence skipped; no new KPI observations.",
  },
  "connectors.intelligenceFailed": {
    tr: "KPI zekâsı tamamlanamadı; kaynak senkronu başarılı.",
    en: "KPI intelligence failed; source sync succeeded.",
  },
  "connectors.mappingLoadFailed": {
    tr: "Eşleme yüklenemedi.",
    en: "Mapping could not be loaded.",
  },
  "connectors.mappingLoadFailedHttp": {
    tr: "Eşleme yüklenemedi (HTTP {status}).",
    en: "Mapping could not be loaded (HTTP {status}).",
  },
  "connectors.mappingJsonInvalid": {
    tr: "Eşleme geçerli JSON olmalı.",
    en: "Mapping must be valid JSON.",
  },
  "connectors.mappingApproveFailed": {
    tr: "Eşleme onaylanamadı.",
    en: "Mapping could not be approved.",
  },
  "connectors.mappingApproveFailedHttp": {
    tr: "Eşleme onaylanamadı (HTTP {status}).",
    en: "Mapping could not be approved (HTTP {status}).",
  },
  "connectors.mappingApproved": {
    tr: "Eşleme v{version} olarak onaylandı; {count} şema önerisi izlendi.",
    en: "Mapping approved as v{version}; {count} schema suggestions tracked.",
  },
  "connectors.scheduleUpdateFailed": {
    tr: "Zamanlama güncellenemedi.",
    en: "Schedule could not be updated.",
  },
  "connectors.scheduleUpdateFailedHttp": {
    tr: "Zamanlama güncellenemedi (HTTP {status}).",
    en: "Schedule could not be updated (HTTP {status}).",
  },
  "connectors.scheduleDisabled": {
    tr: "Konnektör zamanlaması kapatıldı.",
    en: "Connector schedule disabled.",
  },
  "connectors.scheduleSet": {
    tr: "Konnektör zamanlaması {interval} olarak ayarlandı.",
    en: "Connector schedule set to {interval}.",
  },
  "connectors.scheduleValidation": {
    tr: "Zamanlama aralığı 5 ile 525600 dakika arasında bir tam sayı olmalı.",
    en: "Schedule interval must be an integer between 5 and 525600 minutes.",
  },
  "connectors.schedulerRunFailed": {
    tr: "Zamanlayıcı çalıştırılamadı.",
    en: "Scheduler could not run.",
  },
  "connectors.schedulerRunFailedHttp": {
    tr: "Zamanlayıcı çalıştırılamadı (HTTP {status}).",
    en: "Scheduler could not run (HTTP {status}).",
  },
  "connectors.schedulerSummary": {
    tr: "Zamanlayıcı: {due} vadesi gelen çalıştırma, {succeeded} başarılı, {failed} başarısız, {skipped} atlandı.",
    en: "Scheduler: {due} due runs, {succeeded} succeeded, {failed} failed, {skipped} skipped.",
  },
  "connectors.schedulerIntelligenceSummary": {
    tr: "KPI zekâsı: {signals} yeni sinyal, {cases} yeni karar taslağı.",
    en: "KPI intelligence: {signals} new signals, {cases} new decision drafts.",
  },
  "connectors.schedulerIntelligenceSkipped": {
    tr: "Analiz {count} bağlantıda yeni KPI gözlemi olmadığı için atlandı.",
    en: "Analysis skipped for {count} connections with no new KPI observations.",
  },
  "connectors.schedulerIntelligenceFailed": {
    tr: "KPI zekâsı {count} bağlantıda tamamlanamadı; kaynak senkronu başarılı kalmış olabilir.",
    en: "KPI intelligence failed for {count} connections; their source syncs may still have succeeded.",
  },
  "connectors.scheduleOff": { tr: "Kapalı", en: "Off" },
  "connectors.durationDays": { tr: "{count} gün", en: "{count} days" },
  "connectors.durationHours": { tr: "{count} sa", en: "{count} hr" },
  "connectors.durationMinutes": { tr: "{count} dk", en: "{count} min" },
  "connectors.scheduleHealthHeading": {
    tr: "Zamanlayıcı sağlığı",
    en: "Scheduler health",
  },
  "connectors.checkedAt": { tr: "Kontrol: {date}", en: "Checked: {date}" },
  "connectors.notMeasured": { tr: "Henüz ölçülmedi", en: "Not measured yet" },
  "connectors.scheduledConnections": { tr: "Planlı bağlantı", en: "Scheduled connections" },
  "connectors.due": { tr: "Vadesi gelen", en: "Due" },
  "connectors.staleRunning": { tr: "Takılı çalıştırma", en: "Stale running" },
  "connectors.consecutiveFailures": { tr: "Ardışık hata", en: "Consecutive failures" },
  "connectors.healthNextLast": {
    tr: "Sonraki çalışma: {next} · Son başarı: {last}",
    en: "Next run: {next} · Last success: {last}",
  },
  "connectors.healthDelay": { tr: " · {minutes} dk gecikme", en: " · {minutes} min overdue" },
  "connectors.healthErrors": { tr: " · {count} hata", en: " · {count} errors" },
  "connectors.scheduleHealthy": { tr: "Sağlıklı", en: "Healthy" },
  "connectors.scheduleDue": { tr: "Vadesi geldi", en: "Due" },
  "connectors.scheduleOverdue": { tr: "Gecikmiş", en: "Overdue" },
  "connectors.scheduleRunning": { tr: "Çalışıyor", en: "Running" },
  "connectors.scheduleStale": { tr: "Takıldı", en: "Stale" },
  "connectors.scheduleFailing": { tr: "Hata veriyor", en: "Failing" },
  "connectors.scheduleUnscheduled": { tr: "Zamanlanmamış", en: "Unscheduled" },
  "connectors.schedulerNotRun": {
    tr: "Zamanlayıcı henüz çalıştırılmadı; kayıtlı çalıştırma yok.",
    en: "The scheduler has not run yet; there are no recorded runs.",
  },
  "connectors.connectionsHeading": { tr: "Kayıtlı bağlantılar", en: "Saved connections" },
  "connectors.schedulerRunning": { tr: "Zamanlayıcı çalışıyor…", en: "Scheduler running…" },
  "connectors.runDue": { tr: "Vadesi gelenleri çalıştır", en: "Run due schedules" },
  "connectors.noConnections": {
    tr: "Henüz bağlantı yok. Katalogdan bir sistem seçip tanımlayın.",
    en: "No connections yet. Select a system from the catalog and define it.",
  },
  "connectors.history": { tr: "Geçmiş", en: "History" },
  "connectors.mappingApproval": { tr: "Eşleme onayı", en: "Mapping approval" },
  "connectors.syncNow": { tr: "Senkronize et", en: "Sync now" },
  "connectors.uploadFile": { tr: "Dosya yükle", en: "Upload file" },
  "connectors.fileKindLabel": { tr: "Dosya (CSV / Excel / JSON)", en: "File (CSV / Excel / JSON)" },
  "connectors.fileHelp": {
    tr: "Kaydettikten sonra listedeki \"Dosya yükle\" ile CSV, TSV, XLSX, XLS veya JSON yükleyin (en fazla 5 MB). İlk satır sütun adlarıdır; JSON kökü dizi ya da records/data/items olmalı. Eşleme yukarıdaki sütun adlarına göre yapılır; geçersiz satırlar karantinaya alınır, aynı dosya tekrar yüklenirse kayıt çoğalmaz.",
    en: "After saving, use \"Upload file\" in the list to upload CSV, TSV, XLSX, XLS or JSON (max 5 MB). The first row holds column names; a JSON root must be an array or records/data/items. Mapping uses the column names above; invalid rows are quarantined and re-uploading the same file does not duplicate records.",
  },
  "connectors.scheduleLabel": { tr: "Zamanlama", en: "Schedule" },
  "connectors.scheduleIntervalWithMinutes": {
    tr: "{interval} ({minutes} dk aralık)",
    en: "{interval} ({minutes} min interval)",
  },
  "connectors.nextScheduled": {
    tr: "Sonraki çalıştırma: {next} · Son zamanlanmış: {last}",
    en: "Next run: {next} · Last scheduled: {last}",
  },
  "connectors.scheduleIntervalMinutesAria": {
    tr: "Zamanlama aralığı (dakika)",
    en: "Schedule interval (minutes)",
  },
  "connectors.minutesPlaceholder": { tr: "Dakika", en: "Minutes" },
  "connectors.saveInterval": { tr: "Aralığı kaydet", en: "Save interval" },
  "connectors.close": { tr: "Kapat", en: "Disable" },
  "connectors.scheduleHelp": {
    tr: "5–525600 dakika arasında bir aralık girin. Zamanlama kapatıldığında yalnızca manuel senkron çalışır.",
    en: "Enter an interval between 5 and 525600 minutes. When the schedule is off, only manual syncs run.",
  },
  "connectors.syncIssue": {
    tr: "{count} ardışık senkron hatası: {error}",
    en: "{count} consecutive sync failures: {error}",
  },
  "connectors.syncIssueNoError": {
    tr: "{count} ardışık senkron hatası",
    en: "{count} consecutive sync failures",
  },
  "connectors.retry": { tr: "Yeniden dene", en: "Retry" },
  "connectors.retryAdviceRateLimit": {
    tr: "Sağlayıcı oran sınırı uyguladı; kısa bir beklemeden sonra yeniden deneyin.",
    en: "The provider applied a rate limit; wait briefly, then retry.",
  },
  "connectors.retryAdviceTransient": {
    tr: "Geçici bir hata görünüyor; yeniden denemek güvenli.",
    en: "This looks transient; retrying is safe.",
  },
  "connectors.retryAdviceAuth": {
    tr: "Kimlik/izin hatası; yeniden denemek düzeltmez, bağlantı ayarını güncelleyin.",
    en: "Authentication/authorization failure; retrying will not help — update the connection settings.",
  },
  "connectors.retryAdviceManual": {
    tr: "Hata sınıflandırılamadı; çalıştırma geçmişini inceleyip elle karar verin.",
    en: "The failure could not be classified; review the run history and decide manually.",
  },
  "connectors.records": { tr: "Kayıtlar", en: "Records" },
  "connectors.none": { tr: "yok", en: "none" },
  "connectors.intelligenceTransfer": {
    tr: "Zekâya aktarım: {kpi} KPI gözlemi · {events} süreç olayı",
    en: "Intelligence transfer: {kpi} KPI observations · {events} process events",
  },
  "connectors.noRunHistory": { tr: "Çalıştırma geçmişi yok.", en: "No run history." },
  "connectors.runTriggerScheduled": { tr: "Zamanlanmış", en: "Scheduled" },
  "connectors.runTriggerManual": { tr: "Manuel", en: "Manual" },
  "connectors.runStatusSuccess": { tr: "Başarılı", en: "Succeeded" },
  "connectors.runStatusFailed": { tr: "Başarısız", en: "Failed" },
  "connectors.runStatusRunning": { tr: "Çalışıyor", en: "Running" },
  "connectors.runHistoryLine": {
    tr: "{written} yazıldı / {read} okundu · {rejected} karantina",
    en: "{written} written / {read} read · {rejected} quarantined",
  },
  "connectors.sourceSchemaSummary": {
    tr: "Kaynak şema ve eşleme önerileri ({count} alan)",
    en: "Source schema and mapping suggestions ({count} fields)",
  },
  "connectors.sourceFields": { tr: "Kaynak alanları: {fields}", en: "Source fields: {fields}" },
  "connectors.suggestions": { tr: "Öneriler: {suggestions}", en: "Suggestions: {suggestions}" },
  "connectors.noSafeSuggestion": {
    tr: "Kanonik alanlar için güvenli bir eşleme önerisi bulunamadı.",
    en: "No safe mapping suggestion was found for canonical fields.",
  },
  "connectors.mappingApprovedVersion": {
    tr: "Onaylı eşleme v{version}",
    en: "Approved mapping v{version}",
  },
  "connectors.mappingSchemaSummary": {
    tr: "Son şema: {count} alan · {accepted}/{suggested} öneri kabul edildi",
    en: "Latest schema: {count} fields · {accepted}/{suggested} suggestions accepted",
  },
  "connectors.noSchemaObservation": {
    tr: "Henüz şema gözlemi yok; ilk senkrondan sonra öneriler oluşur.",
    en: "No schema observation yet; suggestions appear after the first sync.",
  },
  "connectors.addSuggestionsToDraft": {
    tr: "Önerileri taslağa ekle",
    en: "Add suggestions to draft",
  },
  "connectors.mappingConflicts": {
    tr: "{count} kanonik alan için çelişkili kaynak önerisi var; taslakta otomatik birleştirilmedi.",
    en: "{count} canonical fields have conflicting source suggestions; they were not merged automatically in the draft.",
  },
  "connectors.mappingFieldLabel": {
    tr: "Kanonik alan → kaynak JSON yolu",
    en: "Canonical field → source JSON path",
  },
  "connectors.approving": { tr: "Onaylanıyor…", en: "Approving…" },
  "connectors.approveNewVersion": {
    tr: "Yeni sürümü onayla",
    en: "Approve new version",
  },
  "connectors.mappingVersionHistory": {
    tr: "Eşleme sürüm geçmişi ({count})",
    en: "Mapping version history ({count})",
  },
  "connectors.testConnection": { tr: "Bağlantıyı test et", en: "Test connection" },
  "connectors.testingConnection": { tr: "Bağlantı test ediliyor…", en: "Testing connection…" },
  "connectors.testSucceeded": {
    tr: "Bağlantı başarılı · {records} kayıt · {fields} alan · {latency} ms",
    en: "Connection OK · {records} records · {fields} fields · {latency} ms",
  },
  "connectors.testFailed": {
    tr: "Bağlantı başarısız: {error}",
    en: "Connection failed: {error}",
  },
  "connectors.testFailedHttp": {
    tr: "Bağlantı testi başarısız (HTTP {status}).",
    en: "Connection test failed (HTTP {status}).",
  },
  "connectors.testConnectionFailedFallback": {
    tr: "Bağlantı testi başarısız oldu.",
    en: "Connection test failed.",
  },
  "connectors.testMissingFields": {
    tr: "Eşlenen alanlar kaynakta yok: {fields}",
    en: "Mapped fields missing at source: {fields}",
  },
  "connectors.footnote": {
    tr: "Not: Katalogda “Kimlik bilgisi gerekir” işaretli sistemler aynı REST adaptörünü kullanır; canlı bağlantı müşteri uç noktası ve anahtarı sağlanana kadar doğrulanmış sayılmaz.",
    en: "Note: Systems marked “Requires credentials” use the same REST adapter; a live connection is not considered verified until the customer endpoint and key are provided.",
  },
  "forecast.subtitle": {
    tr: "KPI geçmişinden geriye dönük test edilmiş tahminler. Model karşılaştırması, hata metrikleri ve olasılık aralığı birlikte sunulur; yetersiz veride tahmin üretilmez.",
    en: "Backtested forecasts from KPI history. Model comparison, error metrics and probability intervals are shown together; no forecast is produced when data is insufficient.",
  },
  "forecast.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "forecast.forbidden": {
    tr: "Bu sayfayı görme yetkiniz yok.",
    en: "You do not have permission to view this page.",
  },
  "forecast.kpiListLoadFailedHttp": {
    tr: "KPI listesi yüklenemedi (HTTP {status}).",
    en: "KPI list could not be loaded (HTTP {status}).",
  },
  "forecast.loadFailed": { tr: "Yükleme başarısız.", en: "Loading failed." },
  "forecast.anomaliesLoadFailed": {
    tr: "Erken uyarılar yüklenemedi. Bu, uyarı olmadığı anlamına gelmez.",
    en: "Early warnings could not be loaded. This does not mean there are none.",
  },
  "forecast.retry": { tr: "Yeniden dene", en: "Try again" },
  "forecast.noSeries": { tr: "Henüz KPI serisi bulunmuyor.", en: "No KPI series yet." },
  "forecast.kpiDataLink": { tr: "KPI Verisi", en: "KPI Data" },
  "forecast.noSeriesHelp": {
    tr: "ekranından metriği ve geçmiş değerleri ekleyin; tahmin burada otomatik görünür.",
    en: "add the metric and historical values there; the forecast will appear here automatically.",
  },
  "forecast.seriesNumeric": { tr: "{count} sayısal", en: "{count} numeric" },
  "forecast.earlyWarning": {
    tr: "Erken uyarı — {count} seride sapma",
    en: "Early warning — deviation in {count} series",
  },
  "forecast.anomalyScore": { tr: "skor {score}", en: "score {score}" },
  "forecast.above": { tr: "üst", en: "above" },
  "forecast.below": { tr: "alt", en: "below" },
  "forecast.persistSignals": { tr: "Sinyal olarak kaydet", en: "Save as signals" },
  "forecast.persistingSignals": { tr: "Kaydediliyor...", en: "Saving..." },
  "forecast.signalsGenerated": {
    tr: "{generated} yeni sinyal, {existing} mevcut sinyal; {cases} karar taslağı oluşturuldu.",
    en: "{generated} new signals, {existing} existing signals; {cases} decision drafts created.",
  },
  "forecast.signalsFailed": {
    tr: "Sinyaller kaydedilemedi.",
    en: "Signals could not be saved.",
  },
  "forecast.signalsFailedHttp": {
    tr: "Sinyaller kaydedilemedi (HTTP {status}).",
    en: "Signals could not be saved (HTTP {status}).",
  },
  "forecast.medianMadNote": {
    tr: "Median/MAD tabanlı istatistiksel sinyal; nedensellik iddiası değildir.",
    en: "A median/MAD-based statistical signal; not a claim of causality.",
  },
  "forecast.calculating": { tr: "Hesaplanıyor…", en: "Calculating…" },
  "forecast.forecastLoadFailed": {
    tr: "Tahmin yüklenemedi.",
    en: "Forecast could not be loaded.",
  },
  "forecast.forecastLoadFailedHttp": {
    tr: "Tahmin yüklenemedi (HTTP {status}).",
    en: "Forecast could not be loaded (HTTP {status}).",
  },
  "forecast.evidenceHeading": {
    tr: "Tahmin kanıtı ve sınırları",
    en: "Forecast evidence and limits",
  },
  "forecast.evidenceLevel": { tr: "Geçmiş veriyle sınama", en: "Test on past data" },
  "forecast.missingInResponse": { tr: "Bu yanıtta yok", en: "Not in this response" },
  "forecast.evidenceUnknown": {
    tr: "Kanıt düzeyi belirtilmedi",
    en: "Evidence level not specified",
  },
  "forecast.evidenceHigh": { tr: "Geçmiş testte güçlü", en: "Strong on past data" },
  "forecast.evidenceMedium": { tr: "Geçmiş testte orta", en: "Medium on past data" },
  "forecast.evidenceLow": { tr: "Geçmiş testte zayıf", en: "Weak on past data" },
  "forecast.backtestMae": {
    tr: "Geriye dönük test MAE {mae}",
    en: "Backtest MAE {mae}",
  },
  "forecast.maeMissing": { tr: "MAE bu yanıtta yok.", en: "MAE is not in this response." },
  "forecast.dataFreshness": { tr: "Veri tazeliği", en: "Data freshness" },
  "forecast.lastObservationTime": {
    tr: "Son gözlem zamanı",
    en: "Last observation time",
  },
  "forecast.lastObservationMissing": {
    tr: "Son gözlem zamanı bu yanıtta yok.",
    en: "Last observation time is not in this response.",
  },
  "forecast.uncertaintyRange": { tr: "Belirsizlik aralığı", en: "Uncertainty interval" },
  "forecast.firstPeriodP10P90": { tr: "İlk dönem, P10–P90", en: "First period, P10–P90" },
  "forecast.p10P90Missing": {
    tr: "P10–P90 aralığı üretilmedi.",
    en: "A P10–P90 interval was not produced.",
  },
  "forecast.insufficientEvidenceBody": {
    tr: "Yeterli veri olmadığı için kanıt düzeyi, geriye dönük MAE ve P10–P90 belirsizlik aralığı bu yanıtta yok.",
    en: "Because data is insufficient, evidence level, backtest MAE and the P10–P90 uncertainty interval are not in this response.",
  },
  "forecast.assumptionsHeading": { tr: "Varsayımlar ve sınırlar", en: "Assumptions and limits" },
  "forecast.noAssumptions": {
    tr: "Bu yanıtta varsayım veya sınırlama metni yok.",
    en: "There are no assumption or limitation notes in this response.",
  },
  "forecast.modelMovingAverage": { tr: "Hareketli ortalama", en: "Moving average" },
  "forecast.modelRidge": { tr: "Ridge (gecikme + trend)", en: "Ridge (lag + trend)" },
  "forecast.beatsBaseline": { tr: "Basit yönteme ({baseline}) göre geçmişteki hatası %{pct} daha düşük; {periods} dönemin {won} tanesinde daha iyi.", en: "Its past error is {pct}% lower than the simple method ({baseline}); better in {won} of {periods} periods." },
  "forecast.usesBaseline": { tr: "Hiçbir gelişmiş model basit yöntemi ({baseline}) yeterince geçemedi; tahmin bu yöntemle yapıldı.", en: "No advanced model clearly beat the simple method ({baseline}), so the forecast uses it." },
  "forecast.experimental": { tr: "Deneysel.", en: "Experimental." },
  "forecast.experimentalWhy": { tr: "Bu tahminin isabeti gerçekleşen sonuçlarla henüz yeterince ölçülmedi ({done}/{need}).", en: "Its accuracy has not yet been measured enough against actual results ({done}/{need})." },
  "forecast.modelNaive": { tr: "Naif (son değer)", en: "Naive (last value)" },
  "forecast.modelSes": { tr: "Üstel düzeltme (SES)", en: "Exponential smoothing (SES)" },
  "forecast.modelLinearTrend": { tr: "Doğrusal trend", en: "Linear trend" },
  "forecast.modelSeasonalNaive": { tr: "Mevsimsel (önceki döngünün aynı dönemi)", en: "Seasonal (same period of the previous cycle)" },
  "forecast.modelSeasonalGrowth": { tr: "Mevsimsel + büyüme", en: "Seasonal + growth" },
  "forecast.chartAria": { tr: "Geçmiş ve tahmin grafiği", en: "History and forecast chart" },
  "forecast.ambiguousSources": { tr: "Bu KPI birden fazla veri kaynağından geliyor ve birleştirme sözleşmesi yok. Kaynaklar karıştırılmaz; tahmin için bir kaynak seçin.", en: "This KPI comes from more than one data source and has no merge contract. Sources are not mixed; choose a source to forecast." },
  "forecast.sourceScope": { tr: "Veri kaynağı", en: "Data source" },
  "forecast.sourceOrg": { tr: "Kurum (elle / dosya)", en: "Organization (manual / file)" },
  "forecast.sourceMerged": { tr: "Sözleşmeyle birleşik", en: "Merged by contract" },
  "forecast.sourcesCount": { tr: "{count} kaynak · seçim gerekli", en: "{count} sources · choose one" },
  "forecast.insufficientData": {
    tr: "Tahmin için en az {min} sayısal gözlem gerekir. Mevcut: {current}.",
    en: "A forecast requires at least {min} numeric observations. Current: {current}.",
  },
  "forecast.addMissingHistory": { tr: "Eksik geçmişi ekle →", en: "Add missing history →" },
  "forecast.intervalAdjusted": {
    tr: "Aralıklar geçmiş kapsamaya göre ölçeklendi ({factor}×).",
    en: "Intervals were scaled to historical coverage ({factor}×).",
  },
  "forecast.selectedModel": { tr: "Seçilen model", en: "Selected model" },
  "forecast.period": { tr: "+{step} dönem", en: "+{step} periods" },
  "forecast.modelComparisonHeading": {
    tr: "Model karşılaştırması — geriye dönük test",
    en: "Model comparison — backtest",
  },
  "forecast.tableModel": { tr: "Model", en: "Model" },
  "forecast.tableMae": { tr: "MAE", en: "MAE" },
  "forecast.tableRmse": { tr: "Rmse", en: "Rmse" },
  "forecast.tableMape": { tr: "Mape", en: "Mape" },
  "forecast.tablePoints": { tr: "Nokta", en: "Points" },
  "forecast.provenanceHeading": { tr: "Hesap kaynağı", en: "Calculation provenance" },
  "forecast.engine": { tr: "Motor: {engine}", en: "Engine: {engine}" },
  "forecast.observations": {
    tr: "Kullanılan gözlem: {used} · dışlanan (sayısal olmayan): {excluded}",
    en: "Observations used: {used} · excluded (non-numeric): {excluded}",
  },
  "forecast.evidenceMae": { tr: "{evidence} · MAE {mae}", en: "{evidence} · MAE {mae}" },
  "forecast.calibrationHeading": {
    tr: "Tahmin kalibrasyonu — gerçekleşen",
    en: "Forecast calibration — actual",
  },
  "forecast.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "forecast.saveSnapshot": {
    tr: "Bu tahmini ölçüm için kaydet",
    en: "Save this forecast for measurement",
  },
  "forecast.calibrationDescription": {
    tr: "Kaydedilen ilk adım (P10–P90), sonraki gerçek KPI gözlemiyle karşılaştırılır. Sonuç bir garanti değil, kendi geçmiş isabetimizdir.",
    en: "The saved first step (P10–P90) is compared with the next actual KPI observation. The result is not a guarantee; it is our own historical hit rate.",
  },
  "forecast.snapshotSaveFailed": {
    tr: "Tahmin kaydedilemedi.",
    en: "Forecast could not be saved.",
  },
  "forecast.snapshotSaved": {
    tr: "Tahmin kaydedildi. Sonraki gözlem geldiğinde otomatik ölçülecek.",
    en: "Forecast saved. It will be measured automatically when the next observation arrives.",
  },
  "forecast.measured": { tr: "Ölçülen", en: "Measured" },
  "forecast.pendingCount": { tr: "{count} bekliyor", en: "{count} pending" },
  "forecast.rangeHit": { tr: "Aralık isabeti", en: "Interval hit rate" },
  "forecast.hitsMisses": { tr: "{hits} isabet · {misses} ıska", en: "{hits} hits · {misses} misses" },
  "forecast.meanAbsError": { tr: "Ortalama |hata|", en: "Mean |error|" },
  "forecast.lastRecord": { tr: "Son kayıt", en: "Last record" },
  "forecast.actual": { tr: "gerçek {value}", en: "actual {value}" },
  "forecast.insideRange": { tr: "aralıkta", en: "inside range" },
  "forecast.outsideRange": { tr: "aralık dışında", en: "outside range" },
  "forecast.absError": { tr: "|hata| {value}", en: "|error| {value}" },
  "forecast.evaluationPending": { tr: "ölçüm bekliyor", en: "pending measurement" },
  "forecast.scopeMismatchCount": {
    tr: "{count} kaynak kapsamı uyuşmazlığı (kalibrasyona katılmadı)",
    en: "{count} source scope mismatch(es) (excluded from calibration)",
  },
  "forecast.scopeMismatchOtherSource": {
    tr: "kapsam uyuşmazlığı: gerçekleşen değer başka kaynaktan ({source})",
    en: "scope mismatch: actual came from another source ({source})",
  },
  "forecast.scopeMismatchContract": {
    tr: "kapsam uyuşmazlığı: birleştirme sözleşmesi değişti",
    en: "scope mismatch: merge contract changed",
  },
  "forecast.scopeMismatchLegacy": {
    tr: "kapsam doğrulanamadı: eski kayıt, birden fazla kaynak",
    en: "scope unverified: legacy snapshot, multiple sources",
  },
  "forecast.snapshotScope": { tr: "kaynak: {scope}", en: "source: {scope}" },
  "costPressure.heading": { tr: "Maliyet baskısı: marj nereye gidiyor?", en: "Cost pressure: where is the margin heading?" },
  "costPressure.intro": { tr: "Ürünlerin güncel alış fiyatı, eldeki stok ve satış hızından mekanik olarak hesaplanır. Satış fiyatı değişmezse brüt marjın önümüzdeki aylardaki seyrini gösterir; geçmişte benzer bir şok yaşanmış olması gerekmez.", en: "Computed mechanically from each product's current purchase price, stock on hand and sales velocity. Shows how gross margin moves over the coming months if selling prices stay the same; no past shock of the same kind is required." },
  "costPressure.scenario": { tr: "Senaryo: alış fiyatı değişimi", en: "Scenario: purchase price change" },
  "costPressure.category": { tr: "Kategori (boş = tüm ürünler)", en: "Category (empty = all products)" },
  "costPressure.pct": { tr: "Değişim %", en: "Change %" },
  "costPressure.run": { tr: "Hesapla", en: "Calculate" },
  "costPressure.loading": { tr: "Hesaplanıyor…", en: "Calculating…" },
  "costPressure.noSales": { tr: "Ürün bazında satış kaydı olan bir bağlantı yok. ERP bağlantısında ürün satışları senkronize edilince bu bölüm dolar.", en: "No connection has product-level sales records yet. This section fills in once product sales are synced from the ERP connection." },
  "costPressure.current": { tr: "Bugünkü brüt marj", en: "Current gross margin" },
  "costPressure.steady": { tr: "Eski stok bitince", en: "Once old stock runs out" },
  "costPressure.revenue": { tr: "Aylık satış (analiz edilen ürünler)", en: "Monthly sales (analysed products)" },
  "costPressure.month": { tr: "{n}. ay", en: "Month {n}" },
  "costPressure.points": { tr: "{pts} puan", en: "{pts} pts" },
  "costPressure.topImpacts": { tr: "Marjı en çok eriyecek ürünler", en: "Products losing the most margin" },
  "costPressure.noImpacts": { tr: "Alış fiyatı satılan maliyetin üzerine çıkan ürün yok.", en: "No product's purchase price is above its cost of goods sold." },
  "costPressure.colProduct": { tr: "Ürün", en: "Product" },
  "costPressure.colPrice": { tr: "Satış fiyatı", en: "Selling price" },
  "costPressure.colCostNow": { tr: "Satılan maliyet", en: "Cost sold at" },
  "costPressure.colCostNew": { tr: "Yeni alış", en: "New purchase cost" },
  "costPressure.colCover": { tr: "Stok (gün)", en: "Stock (days)" },
  "costPressure.colImpact": { tr: "Aylık brüt kâr etkisi", en: "Monthly gross profit impact" },
  "costPressure.colKeepPrice": { tr: "Marjı koruyan fiyat", en: "Price that keeps margin" },
  "costPressure.excluded": { tr: "{n} ürün hesaba katılmadı (son dönemde satış yok veya maliyet eksik).", en: "{n} products were left out (no recent sales or missing cost)." },
  "costPressure.meta": { tr: "Kaynak: {source} · {products} ürün · son satış {days} gün önce", en: "Source: {source} · {products} products · last sale {days} days ago" },
  "costPressure.assumptionsHeading": { tr: "Varsayımlar", en: "Assumptions" },
  "costPressure.assumeWindow": { tr: "Satış hızı ve satış fiyatı son {days} günün ortalamasıyla sabit kabul edildi.", en: "Sales velocity and selling price are held at the last {days} days' average." },
  "costPressure.assumeFifo": { tr: "Eldeki stok önce satılır; stok bitince yeni alış fiyatı geçerli olur.", en: "Stock on hand sells first; the new purchase price applies once it runs out." },
  "costPressure.assumeCost": { tr: "Yeni alış fiyatı, ürünün son alış fiyatıdır (senaryo varsa üzerine uygulanır).", en: "The new purchase cost is the product's latest purchase price (with the scenario applied on top)." },
  "costPressure.assumePrice": { tr: "Satış fiyatı güncellenirse etki azalır; \"marjı koruyan fiyat\" bunun için gereken fiyattır.", en: "Updating selling prices reduces the impact; \"price that keeps margin\" is the price needed for that." },
  "costPressure.extHeading": { tr: "Dış fiyat uyarıları", en: "External price warnings" },
  "costPressure.extIntro": { tr: "Dünya fiyatları tedarikçi fiyatına genellikle gecikmeli ve kısmen yansır. Bu değerler marj hesabına otomatik girmez; gerekirse yukarıdaki senaryoya ekleyin.", en: "World prices usually reach supplier prices late and partially. These values are not added to the margin calculation; add them to the scenario above if needed." },
  "costPressure.extMonthly": { tr: "aylık", en: "monthly" },
  "costPressure.extThreeMonth": { tr: "3 ay", en: "3 months" },
  "costPressure.extInput": { tr: "kritik girdiniz", en: "your critical input" },
  "costPressure.extStale": { tr: "eski veri", en: "stale data" },
  "costPressure.extNoInputs": { tr: "Kritik girdi listesi tanımlanmadı; tüm toplanan seriler gösteriliyor. Dış veri ayarlarından girdilerinizi ekleyin.", en: "No critical input list is set; all collected series are shown. Add your inputs in external data settings." },
  "costPressure.extSource": { tr: "Kaynak", en: "Source" },
  "costPressure.failed": { tr: "Maliyet baskısı hesaplanamadı.", en: "Cost pressure could not be calculated." },
  "forecast.noSnapshots": {
    tr: "Henüz kaydedilmiş tahmin yok.",
    en: "No saved forecasts yet.",
  },
  "forecast.retentionPolicy": {
    tr: "Saklama politikası: {maxAgeDays} gün / etiket başına {maxPerLabel} kayıt · kurumda {total} anlık görüntü · {archive}",
    en: "Retention policy: {maxAgeDays} days / {maxPerLabel} records per label · {total} snapshots in the organization · {archive}",
  },
  "forecast.noArchiveCandidates": { tr: "arşiv adayı yok.", en: "no archive candidates." },
  "forecast.archiveCandidates": {
    tr: "{count} arşiv adayı (silme yapılmaz, yalnızca rapor).",
    en: "{count} archive candidates (nothing is deleted; report only).",
  },
  "ledger.subtitle": {
    tr: "Alınan kararlar ve kaydedilmiş sonuçları. Kurumsal öğrenme: hangi karar hangi koşulda işe yaradı.",
    en: "Decisions made and their recorded outcomes. Institutional learning: which decision worked under which conditions.",
  },
  "ledger.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "ledger.unauthorized": {
    tr: "Bu sayfa için oturum gerekir.",
    en: "This page requires an enterprise session.",
  },
  "ledger.forbidden": {
    tr: "Karar geçmişini görüntüleme yetkiniz yok.",
    en: "You do not have permission to view decision history.",
  },
  "ledger.loadFailedHttp": {
    tr: "Karar geçmişi yüklenemedi (HTTP {status}).",
    en: "Decision history could not be loaded (HTTP {status}).",
  },
  "ledger.loadFailed": { tr: "Yükleme başarısız.", en: "Loading failed." },
  "ledger.empty": {
    tr: "Henüz karar kaydı bulunmuyor.",
    en: "No decision records yet.",
  },
  "ledger.totalDecisions": { tr: "Toplam karar", en: "Total decisions" },
  "ledger.withOutcome": { tr: "Sonuçlanan", en: "With outcome" },
  "ledger.withVerifiedMeasurement": { tr: "KPI ile doğrulanan", en: "KPI-verified" },
  "ledger.improved": { tr: "İyileşen", en: "Improved" },
  "ledger.worsened": { tr: "Kötüleşen", en: "Worsened" },
  "ledger.executionHeading": {
    tr: "Karar ve yürütme bağlantısı",
    en: "Decision and execution link",
  },
  "ledger.executionSummary": {
    tr: "{count} aksiyon · her geçiş değişmez olay kaydı taşır",
    en: "Actions: {count} · every transition carries an immutable event record",
  },
  "ledger.statusOpen": { tr: "Açık", en: "Open" },
  "ledger.statusInProgress": { tr: "Yürütülüyor", en: "In progress" },
  "ledger.statusDone": { tr: "Tamamlandı", en: "Done" },
  "ledger.statusCancelled": { tr: "İptal", en: "Cancelled" },
  "ledger.economicsHeading": {
    tr: "Sayısal ekonomik etki",
    en: "Quantified economic impact",
  },
  "ledger.economicsSummary": {
    tr: "{count} mutabık karar · para birimleri ayrı toplanır",
    en: "{count} reconciled decisions · currencies are totaled separately",
  },
  "ledger.economicsLine": {
    tr: "Beklenen {expected} · Gerçekleşen {actual}",
    en: "Expected {expected} · Actual {actual}",
  },
  "ledger.economicsVariance": {
    tr: "Mutabık fark {variance} · {count} çift",
    en: "Reconciled variance {variance} · {count} pairs",
  },
  "ledger.learningHeading": { tr: "Kapalı döngü öğrenme", en: "Closed-loop learning" },
  "ledger.learningAcceptance": {
    tr: "Öneri kabul oranı {rate} · {count} karar",
    en: "Recommendation acceptance rate {rate} · decisions: {count}",
  },
  "ledger.rangeAccuracy": { tr: "Aralık isabeti", en: "Interval hit rate" },
  "ledger.rangeHits": {
    tr: "{hits} isabet · {misses} ıska",
    en: "{hits} hits · {misses} misses",
  },
  "ledger.rangeCoverage": { tr: "Aralık kapsamı", en: "Interval coverage" },
  "ledger.rangeEvaluable": {
    tr: "{count} değerlendirilebilir",
    en: "{count} evaluable",
  },
  "ledger.rangeGaps": {
    tr: "{missing} aralıksız · {mismatch} para birimi farkı",
    en: "{missing} without range · {mismatch} currency mismatches",
  },
  "ledger.acceptedRejected": { tr: "Kabul / ret", en: "Accepted / rejected" },
  "ledger.modifiedCount": {
    tr: "{count} değiştirilmiş",
    en: "{count} modified",
  },
  "ledger.confidenceBuckets": { tr: "Güven kovaları", en: "Confidence buckets" },
  "ledger.bucketCount": { tr: "{count} kova", en: "{count} buckets" },
  "ledger.lowSample": {
    tr: "Düşük örneklem açıkça gösterilir",
    en: "Low sample sizes are shown explicitly",
  },
  "ledger.tableConfidence": { tr: "Güven", en: "Confidence" },
  "ledger.tableDecisions": { tr: "Karar", en: "Decisions" },
  "ledger.tableResolved": { tr: "Sonuçlanan", en: "Resolved" },
  "ledger.tableImprovement": { tr: "İyileşme", en: "Improvement" },
  "ledger.tableRangeHit": { tr: "Aralık isabeti", en: "Interval hit rate" },
  "ledger.sampleCount": { tr: "({count} örnek)", en: "({count} samples)" },
  "ledger.calibrationHeading": { tr: "Güven kalibrasyonu", en: "Confidence calibration" },
  "ledger.calibrationInsufficient": {
    tr: "Kanıt yetersiz · kova başına en az {threshold} sonuç gerekir",
    en: "Insufficient evidence · at least {threshold} outcomes per bucket required",
  },
  "ledger.calibrationDerived": {
    tr: "{count} sonuçlanan karardan türetildi",
    en: "Derived from {count} resolved decisions",
  },
  "ledger.tableSample": { tr: "Örnek", en: "Sample" },
  "ledger.tableObservedImprovement": {
    tr: "Gözlenen iyileşme",
    en: "Observed improvement",
  },
  "ledger.tableAssessment": { tr: "Değerlendirme", en: "Assessment" },
  "ledger.tableAdjustedConfidence": {
    tr: "Düzeltilmiş güven",
    en: "Adjusted confidence",
  },
  "ledger.directionOverconfident": { tr: "Aşırı güvenli", en: "Overconfident" },
  "ledger.directionAligned": { tr: "Tutarlı", en: "Aligned" },
  "ledger.directionUnderconfident": { tr: "Temkinli", en: "Underconfident" },
  "ledger.gapPoints": { tr: "(fark {gap} puan)", en: "(gap {gap} points)" },
  "ledger.samplesNeeded": {
    tr: "Kanıt yetersiz · {count} sonuç daha gerekli",
    en: "Insufficient evidence · {count} more outcomes required",
  },
  "ledger.confidenceValue": { tr: "%{value}", en: "{value}%" },
  "ledger.choiceAccepted": { tr: "Kabul", en: "Accepted" },
  "ledger.choiceRejected": { tr: "Ret", en: "Rejected" },
  "ledger.choiceModified": { tr: "Değiştirilmiş", en: "Modified" },
  "ledger.stateDraft": { tr: "Taslak", en: "Draft" },
  "ledger.stateUnderReview": { tr: "İnceleniyor", en: "Under review" },
  "ledger.stateAwaitingApproval": { tr: "Onay bekliyor", en: "Awaiting approval" },
  "ledger.stateApproved": { tr: "Onaylandı", en: "Approved" },
  "ledger.stateRejected": { tr: "Reddedildi", en: "Rejected" },
  "ledger.stateInExecution": { tr: "Yürütmede", en: "In execution" },
  "ledger.stateCompleted": { tr: "Tamamlandı", en: "Completed" },
  "ledger.stateOutcomeReview": { tr: "Sonuç incelemesi", en: "Outcome review" },
  "ledger.stateClosed": { tr: "Kapandı", en: "Closed" },
  "ledger.actionOpen": { tr: "Açık", en: "Open" },
  "ledger.actionInProgress": { tr: "Yürütülüyor", en: "In progress" },
  "ledger.actionDone": { tr: "Tamamlandı", en: "Done" },
  "ledger.actionCancelled": { tr: "İptal", en: "Cancelled" },
  "ledger.entryMeta": {
    tr: "{choice} · {decidedBy} · {date} · güven {confidence}",
    en: "{choice} · {decidedBy} · {date} · confidence {confidence}",
  },
  "ledger.resultImproved": { tr: "İyileşti", en: "Improved" },
  "ledger.resultUnchanged": { tr: "Değişmedi", en: "Unchanged" },
  "ledger.resultWorsened": { tr: "Kötüleşti", en: "Worsened" },
  "ledger.resultPending": { tr: "Sonuç bekliyor", en: "Awaiting outcome" },
  "ledger.executionLabel": { tr: "Yürütme:", en: "Execution:" },
  "ledger.executionMeta": {
    tr: "{status} · {owner} · {count} olay",
    en: "{status} · {owner} · events: {count}",
  },
  "ledger.decisionState": { tr: "Karar durumu: {state}", en: "Decision state: {state}" },
  "ledger.dueDate": { tr: "· Son tarih {date}", en: "· Due {date}" },
  "ledger.note": { tr: "· Not: {note}", en: "· Note: {note}" },
  "ledger.noExecution": {
    tr: "Yürütme kaydı yok · Karar durumu: {state}",
    en: "No execution record · Decision state: {state}",
  },
  "ledger.businessImpact": { tr: "Beklenen etki:", en: "Expected impact:" },
  "ledger.expectedNumeric": { tr: "Sayısal beklenti:", en: "Quantified expectation:" },
  "ledger.rangeText": { tr: "· aralık {low} – {high}", en: "· range {low} – {high}" },
  "ledger.basis": { tr: "Dayanak: {basis}", en: "Basis: {basis}" },
  "ledger.assumptions": { tr: "Varsayımlar: {list}", en: "Assumptions: {list}" },
  "ledger.actual": { tr: "Gerçekleşen:", en: "Actual:" },
  "ledger.variance": { tr: "· fark {amount} ({percent})", en: "· variance {amount} ({percent})" },
  "ledger.varianceUnavailable": {
    tr: "Fark hesaplanmadı: beklenen ve gerçekleşen para birimi farklı.",
    en: "Variance not calculated: expected and actual currencies differ.",
  },
  "ledger.evidence": { tr: "Kanıt: {evidence}", en: "Evidence: {evidence}" },
  "ledger.outcome": { tr: "Sonuç:", en: "Outcome:" },
  "ledger.lesson": { tr: "Ders:", en: "Lesson:" },
  "ledger.verifiedMeasurement": { tr: "Doğrulanmış KPI ölçümü", en: "Verified KPI measurement" },
  "ledger.measurementLine": {
    tr: "{kpi}: {before} → {after} (fark {delta}, {percent})",
    en: "{kpi}: {before} → {after} (change {delta}, {percent})",
  },
  "ledger.measurementSource": {
    tr: "Kaynak: {beforeSource} / {afterSource}",
    en: "Source: {beforeSource} / {afterSource}",
  },
  "ledger.measurementWindow": {
    tr: "Eylem {start} – {end} · ölçüm {measured}",
    en: "Action {start} – {end} · measured {measured}",
  },
  "ledger.measurementMethod": { tr: "Yöntem: {method}", en: "Method: {method}" },
  "ledger.measurementDefinition": {
    tr: "Birim: {unit} · Tanım kaynağı: {source} · Sürüm: {version} · Formül hash: {hash}",
    en: "Unit: {unit} · Definition source: {source} · Version: {version} · Formula hash: {hash}",
  },
  "ledger.versionHashOnly": {
    tr: "etiket yok (hash ile doğrulandı)",
    en: "no label (verified by hash)",
  },
  "ledger.approvalProvenance": {
    tr: "Onay provenance'ı: {user} · rol {role} · yetki {permission} · kaynak {source} · {time} · audit {audit}",
    en: "Approval provenance: {user} · role {role} · permission {permission} · source {source} · {time} · audit {audit}",
  },
  "ledger.measurementCausality": {
    tr: "Bu, eylem sonrası gözlenen KPI değişimidir; eylemin nedensel etkisi kanıtlanmamıştır.",
    en: "This is the KPI change observed after the action; the action's causal effect is not proven.",
  },
  "ledger.directionLowerIsBetter": { tr: "düşük daha iyi", en: "lower is better" },
  "ledger.directionHigherIsBetter": { tr: "yüksek daha iyi", en: "higher is better" },
  "ledger.percentBaseZero": { tr: "taban sıfır", en: "zero baseline" },
  "ledger.rateNoSample": { tr: "örnek yok", en: "no samples" },
  "audit.subtitle": {
    tr: "Kurumunuzdaki kritik işlemler hash zinciriyle kayıt altına alınır. Bu ekran salt okunurdur.",
    en: "Critical operations in your organization are recorded in a hash chain. This screen is read-only.",
  },
  "audit.limitLabel": { tr: "Gösterilecek olay", en: "Events to show" },
  "audit.limitOption": { tr: "Son {count} olay", en: "Last {count} events" },
  "audit.verify": { tr: "Zinciri doğrula", en: "Verify chain" },
  "audit.verifying": { tr: "Doğrulanıyor…", en: "Verifying…" },
  "audit.eventsHeading": { tr: "Denetim olayları", en: "Audit events" },
  "audit.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "audit.empty": {
    tr: "Kayıtlı denetim olayı bulunmuyor.",
    en: "No audit events recorded.",
  },
  "audit.unauthorized": {
    tr: "Bu ekranı görmek için oturum açmanız gerekiyor.",
    en: "You must sign in to view this screen.",
  },
  "audit.forbidden": {
    tr: "Bu ekranı görüntülemek için yetkiniz yok.",
    en: "You do not have permission to view this screen.",
  },
  "audit.invalidRequest": { tr: "Geçersiz istek.", en: "Invalid request." },
  "audit.loadFailed": {
    tr: "Denetim olayları yüklenemedi.",
    en: "Audit events could not be loaded.",
  },
  "audit.retry": { tr: "Yeniden dene", en: "Try again" },
  "audit.loadFailedHttp": {
    tr: "Denetim verisi yüklenemedi (HTTP {status}).",
    en: "Audit data could not be loaded (HTTP {status}).",
  },
  "audit.verifyMissing": {
    tr: "Doğrulama sonucu alınamadı.",
    en: "Verification result was not received.",
  },
  "audit.verifyFailed": {
    tr: "Zincir doğrulanamadı.",
    en: "The chain could not be verified.",
  },
  "audit.chainValid": { tr: "Zincir geçerli.", en: "Chain is valid." },
  "audit.chainInvalid": { tr: "Zincir geçersiz.", en: "Chain is invalid." },
  "audit.checkedSkipped": {
    tr: "Kontrol edilen: {checked} olay · Atlanan: {skipped}",
    en: "Checked: {checked} events · Skipped: {skipped}",
  },
  "audit.firstBroken": { tr: "İlk bozulma:", en: "First break:" },
  "audit.tableTime": { tr: "Tarih / saat", en: "Date / time" },
  "audit.tableActor": { tr: "Aktör", en: "Actor" },
  "audit.tableType": { tr: "Tür", en: "Type" },
  "audit.tableSummary": { tr: "Özet", en: "Summary" },
  "audit.tableDetail": { tr: "Ayrıntı", en: "Detail" },
  "audit.tableHash": { tr: "Hash", en: "Hash" },
  "audit.type.login": { tr: "Oturum açma", en: "Sign-in" },
  "audit.type.sessions_revoked": { tr: "Oturumlar iptal edildi", en: "Sessions revoked" },
  "audit.type.session_revoked": { tr: "Oturum iptal edildi", en: "Session revoked" },
  "audit.type.password_changed": { tr: "Parola değiştirildi", en: "Password changed" },
  "audit.type.user_created": { tr: "Kullanıcı oluşturuldu", en: "User created" },
  "audit.type.user_updated": { tr: "Kullanıcı güncellendi", en: "User updated" },
  "audit.type.api_key_created": { tr: "API anahtarı oluşturuldu", en: "API key created" },
  "audit.type.api_key_revoked": { tr: "API anahtarı iptal edildi", en: "API key revoked" },
  "audit.type.business_profile_confirmed": { tr: "İş bağlamı onaylandı", en: "Business profile confirmed" },
  "audit.type.connector_config_created": { tr: "Bağlantı yapılandırması oluşturuldu", en: "Connector configuration created" },
  "audit.type.connector_schedule_updated": { tr: "Bağlantı zamanlaması güncellendi", en: "Connector schedule updated" },
  "audit.type.connector_sync_completed": { tr: "Bağlantı senkronu tamamlandı", en: "Connector sync completed" },
  "audit.type.connector_sync_failed": { tr: "Bağlantı senkronu başarısız", en: "Connector sync failed" },
  "audit.type.connector_sync_succeeded": { tr: "Bağlantı senkronu başarılı", en: "Connector sync succeeded" },
  "audit.type.bitrix24_connection_test": { tr: "Bitrix24 bağlantı testi", en: "Bitrix24 connection test" },
  "audit.type.data_ingested": { tr: "Veri alındı", en: "Data ingested" },
  "audit.type.events_ingested": { tr: "Süreç olayları alındı", en: "Process events ingested" },
  "audit.type.document_ingested": { tr: "Belge alındı", en: "Document ingested" },
  "audit.type.data_quality_quarantined": { tr: "Veri kalitesi karantinası", en: "Data quality quarantined" },
  "audit.type.data_quality_resolved": { tr: "Veri kalitesi sorunu çözüldü", en: "Data quality issue resolved" },
  "audit.type.decision_ledger_exported": { tr: "Karar defteri dışa aktarıldı", en: "Decision ledger exported" },
  "audit.type.decision_state_updated": { tr: "Karar durumu güncellendi", en: "Decision state updated" },
  "audit.type.decision_made": { tr: "Karar verildi", en: "Decision made" },
  "audit.type.decision_signal_linked": { tr: "Karar sinyali bağlandı", en: "Decision signal linked" },
  "audit.type.action_created": { tr: "Aksiyon oluşturuldu", en: "Action created" },
  "audit.type.action_transition": { tr: "Aksiyon durumu değişti", en: "Action transitioned" },
  "audit.type.execution_intent_prepared": { tr: "Yürütme niyeti hazırlandı", en: "Execution intent prepared" },
  "audit.type.execution_intent_approved": { tr: "Yürütme niyeti onaylandı", en: "Execution intent approved" },
  "audit.type.causal_link_created": { tr: "Nedensel bağlantı oluşturuldu", en: "Causal link created" },
  "audit.type.causal_link_status_updated": { tr: "Nedensel bağlantı durumu güncellendi", en: "Causal link status updated" },
  "audit.type.forecast_snapshot_created": { tr: "Tahmin anlık görüntüsü oluşturuldu", en: "Forecast snapshot created" },
  "audit.type.forecast_snapshots_captured": { tr: "Tahmin anlık görüntüleri alındı", en: "Forecast snapshots captured" },
  "audit.type.kpi_point_deleted": { tr: "KPI noktası silindi", en: "KPI point deleted" },
  "audit.type.kpi_values_recorded": { tr: "KPI değerleri kaydedildi", en: "KPI values recorded" },
  "audit.type.kpi_drafts_generated": { tr: "KPI taslakları oluşturuldu", en: "KPI drafts generated" },
  "audit.type.local_migration": { tr: "Yerel veri göçü", en: "Local migration" },
  "audit.type.outcome_recorded": { tr: "Sonuç kaydedildi", en: "Outcome recorded" },
  "audit.type.scenario_saved": { tr: "Senaryo kaydedildi", en: "Scenario saved" },
  "audit.type.survivorship_policy_updated": { tr: "Baskın kayıt politikası güncellendi", en: "Survivorship policy updated" },
  "audit.type.tais_decisions_seed": { tr: "TAIS karar verisi yüklendi", en: "TAIS decision fixture seeded" },
  "audit.type.tais_seed": { tr: "TAIS verisi yüklendi", en: "TAIS fixture seeded" },
  "audit.type.tais_seed_reset": { tr: "TAIS verisi sıfırlandı", en: "TAIS fixture reset" },
  "audit.type.webhook_secret_rotated": { tr: "Webhook sırrı yenilendi", en: "Webhook secret rotated" },
  "settings.sessionSubtitle": {
    tr: "Kurumsal oturum bilgileri sunucu oturumundan okunur; kurum ve rol bu ekrandan değiştirilemez.",
    en: "Enterprise session details are read from the server session; organization and role cannot be changed here.",
  },
  "settings.organization": { tr: "Kurum:", en: "Organization:" },
  "settings.user": { tr: "Kullanıcı:", en: "User:" },
  "settings.role": { tr: "Rol:", en: "Role:" },
  "settings.theme": { tr: "Görünüm:", en: "Appearance:" },
  "settings.themeLight": { tr: "Açık", en: "Light" },
  "settings.themeDark": { tr: "Koyu", en: "Dark" },
  "settings.roleLabel": { tr: "Rol", en: "Role" },
  "settings.dataMode": { tr: "Veri modu:", en: "Data mode:" },
  "settings.demoData": {
    tr: "Bitrix24 uyumlu demo verisi",
    en: "Bitrix24-compatible demo data",
  },
  "settings.dataMode.demo": { tr: "Demo (sentetik TAIS demo verisi)", en: "Demo (synthetic TAIS demo data)" },
  "settings.dataMode.local": { tr: "Yerel (elle girilen veya CSV/Excel ile yüklenen kurum verisi)", en: "Local (organization data entered manually or uploaded via CSV/Excel)" },
  "settings.dataMode.live": { tr: "Canlı (etkin veri bağlantısı üzerinden kurum verisi)", en: "Live (organization data via an active data connection)" },
  "settings.dataMode.connectors": { tr: "Etkin veri bağlantısı: {count}", en: "Active data connections: {count}" },
  "settings.aiModeLabel": { tr: "AI sağlayıcısı:", en: "AI provider:" },
  "settings.aiMode.evren": { tr: "EVREN LLM API", en: "EVREN LLM API" },
  "settings.aiMode.local": { tr: "Yerel model (Ollama)", en: "Local model (Ollama)" },
  "settings.aiMode.cloud": { tr: "Bulut sağlayıcı (Gemini)", en: "Cloud provider (Gemini)" },
  "settings.aiMode.openaiCompatible": { tr: "OpenAI uyumlu uç nokta", en: "OpenAI-compatible endpoint" },
  "settings.aiMode.demo": { tr: "Demo (deterministik; model çağrılmaz)", en: "Demo (deterministic; no model is called)" },
  "settings.dbBackendLabel": { tr: "Veritabanı:", en: "Database:" },
  "settings.dbBackend.pglite": { tr: "Bu bilgisayarda yerel veritabanı", en: "Local database on this computer" },
  "settings.dbBackend.postgres": { tr: "PostgreSQL sunucusu", en: "PostgreSQL server" },
  "settings.runtimeLoading": { tr: "Çalışma modu yükleniyor…", en: "Loading runtime mode…" },
  "settings.runtimeLoadFailed": { tr: "Çalışma modu okunamadı.", en: "Could not read the runtime mode." },
  "settings.runtimeRetry": { tr: "Yeniden dene", en: "Retry" },
  "settings.profileTitle": { tr: "Profilinizi", en: "Manage your" },
  "settings.profileAccent": { tr: "yönetin.", en: "profile." },
  "settings.profileSubtitle": {
    tr: "Şirket, sektör ve rol bilgilerinizi buradan güncelleyebilirsiniz.",
    en: "You can update your company, sector, and role details here.",
  },
  "settings.companyName": { tr: "Şirket adı", en: "Company name" },
  "settings.sector": { tr: "Sektör", en: "Sector" },
  "settings.saved": { tr: "Kaydedildi.", en: "Saved." },
  "settings.sector.aviation": { tr: "Havacılık", en: "Aviation" },
  "settings.sector.customerops": { tr: "Müşteri Operasyonları", en: "Customer Operations" },
  "settings.sector.agri": { tr: "Tarım & Hayvancılık", en: "Agriculture & Livestock" },
  "settings.sector.manufacturing": { tr: "Üretim & Sanayi", en: "Manufacturing & Industry" },
  "settings.sector.food": { tr: "Gıda & Unlu Mamuller", en: "Food & Bakery" },
  "settings.sector.retail": { tr: "Perakende & Ticaret", en: "Retail & Commerce" },
  "settings.sector.logistics": { tr: "Lojistik & Ulaşım", en: "Logistics & Transport" },
  "settings.sector.finance": { tr: "Finans & Bankacılık", en: "Finance & Banking" },
  "settings.sector.health": { tr: "Sağlık", en: "Healthcare" },
  "settings.sector.energy": { tr: "Enerji", en: "Energy" },
  "settings.sector.other": { tr: "Diğer", en: "Other" },
  "settings.role.ceo": { tr: "CEO", en: "CEO" },
  "settings.role.finance": { tr: "Finans", en: "Finance" },
  "settings.role.hr": { tr: "İnsan Kaynakları", en: "Human Resources" },
  "settings.role.operations": { tr: "Operasyon", en: "Operations" },
  "settings.role.bizdev": { tr: "İş Geliştirme", en: "Business Development" },
  "settings.role.product": { tr: "Ürün / Teknoloji", en: "Product / Tech" },
  "settings.password.title": { tr: "Parola değiştir", en: "Change password" },
  "settings.password.help": {
    tr: "Parola en az {min}, en fazla {max} karakter olmalıdır. Boşluklar da parolanın parçasıdır.",
    en: "Password must be between {min} and {max} characters. Spaces are part of the password.",
  },
  "settings.password.current": { tr: "Mevcut parola", en: "Current password" },
  "settings.password.new": { tr: "Yeni parola", en: "New password" },
  "settings.password.confirm": { tr: "Yeni parola tekrar", en: "Confirm new password" },
  "settings.password.currentRequired": {
    tr: "Mevcut parolanızı girin.",
    en: "Enter your current password.",
  },
  "settings.password.min": {
    tr: "Yeni parola en az {min} karakter olmalı.",
    en: "New password must be at least {min} characters.",
  },
  "settings.password.max": {
    tr: "Yeni parola en fazla {max} karakter olmalı.",
    en: "New password must be at most {max} characters.",
  },
  "settings.password.same": {
    tr: "Yeni parola mevcut parolayla aynı olamaz.",
    en: "New password cannot be the same as the current password.",
  },
  "settings.password.mismatch": {
    tr: "Yeni parola ve tekrarı eşleşmiyor.",
    en: "New password and confirmation do not match.",
  },
  "settings.password.failedHttp": {
    tr: "Parola değiştirilemedi (HTTP {status}).",
    en: "Password could not be changed (HTTP {status}).",
  },
  "settings.password.network": {
    tr: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.",
    en: "Could not reach the server. Check your connection and try again.",
  },
  "settings.password.success": { tr: "Parola değiştirildi.", en: "Password changed." },
  "settings.password.submitting": { tr: "Değiştiriliyor…", en: "Changing…" },
  "settings.password.submit": { tr: "Parolayı değiştir", en: "Change password" },
  "settings.sessions.title": { tr: "Aktif oturumlar", en: "Active sessions" },
  "settings.sessions.subtitle": {
    tr: "Hesabınızdaki cihaz/oturumlar. Tanımadığınız bir oturum varsa kapatın.",
    en: "Devices and sessions on your account. Close any session you do not recognize.",
  },
  "settings.sessions.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "settings.sessions.empty": { tr: "Aktif oturum bulunamadı.", en: "No active sessions found." },
  "settings.sessions.current": { tr: "Bu oturum", en: "This session" },
  "settings.sessions.other": { tr: "Diğer oturum", en: "Other session" },
  "settings.sessions.activeBadge": { tr: "Aktif", en: "Active" },
  "settings.sessions.started": { tr: "Başlangıç: {date}", en: "Started: {date}" },
  "settings.sessions.expires": { tr: "Bitiş: {date}", en: "Expires: {date}" },
  "settings.sessions.revoke": { tr: "Oturumu kapat", en: "Revoke session" },
  "settings.sessions.device": { tr: "Cihaz: {device}", en: "Device: {device}" },
  "settings.sessions.lastSeen": { tr: "Son görülme: {date}", en: "Last seen: {date}" },
  "settings.sessions.unknownDevice": { tr: "Bilinmeyen cihaz", en: "Unknown device" },
  "settings.sessions.revokeAll": {
    tr: "Diğer tüm oturumları kapat",
    en: "Revoke all other sessions",
  },
  "settings.sessions.revoked": { tr: "Oturum kapatıldı.", en: "Session revoked." },
  "settings.sessions.failedHttp": {
    tr: "İşlem başarısız oldu (HTTP {status}).",
    en: "Operation failed (HTTP {status}).",
  },
  "settings.sessions.network": {
    tr: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.",
    en: "Could not reach the server. Check your connection and try again.",
  },
  "settings.users.title": { tr: "Kullanıcılar", en: "Users" },
  "settings.users.subtitle": {
    tr: "Kurumunuzdaki kullanıcıları ve rollerini yönetin. Yetkiler her istekte sunucuda denetlenir.",
    en: "Manage users and roles in your organization. Permissions are checked server-side on every request.",
  },
  "settings.users.loading": { tr: "Kullanıcılar yükleniyor…", en: "Loading users…" },
  "settings.users.retry": { tr: "Yeniden dene", en: "Try again" },
  "settings.users.empty": {
    tr: "Bu kurumda henüz kullanıcı yok.",
    en: "There are no users in this organization yet.",
  },
  "settings.users.newTitle": { tr: "Yeni kullanıcı", en: "New user" },
  "settings.users.tempPasswordHelp": {
    tr: "Geçici parola en az {min} karakter olmalıdır.",
    en: "Temporary password must be at least {min} characters.",
  },
  "settings.users.email": { tr: "E-posta", en: "Email" },
  "settings.users.displayName": { tr: "Görünen ad", en: "Display name" },
  "settings.users.role": { tr: "Rol", en: "Role" },
  "settings.users.tempPassword": { tr: "Geçici parola", en: "Temporary password" },
  "settings.users.created": { tr: "Kullanıcı oluşturuldu.", en: "User created." },
  "settings.users.creating": { tr: "Oluşturuluyor…", en: "Creating…" },
  "settings.users.create": { tr: "Kullanıcı oluştur", en: "Create user" },
  "settings.users.failedHttp": {
    tr: "İşlem başarısız oldu (HTTP {status}).",
    en: "Operation failed (HTTP {status}).",
  },
  "settings.users.network": {
    tr: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip yeniden deneyin.",
    en: "Could not reach the server. Check your connection and try again.",
  },
  "settings.users.passwordMin": {
    tr: "Parola en az {min} karakter olmalı.",
    en: "Password must be at least {min} characters.",
  },
  "settings.users.passwordMax": {
    tr: "Parola en fazla {max} karakter olmalı.",
    en: "Password must be at most {max} characters.",
  },
  "settings.users.statusActive": { tr: "Etkin", en: "Active" },
  "settings.users.statusDisabled": { tr: "Devre dışı", en: "Disabled" },
  "settings.users.status": { tr: "Durum", en: "Status" },
  "settings.users.save": { tr: "Kaydet", en: "Save" },
  "settings.users.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "settings.users.resetPassword": { tr: "Parola sıfırla", en: "Reset password" },
  "settings.users.resetPasswordAria": {
    tr: "{name} için parola sıfırla",
    en: "Reset password for {name}",
  },
  "settings.users.statusAria": {
    tr: "{name} hesabı {status}",
    en: "Account for {name} is {status}",
  },
  "settings.users.saveAria": {
    tr: "{name} değişikliklerini kaydet",
    en: "Save changes for {name}",
  },
  "settings.users.newPassword": { tr: "Yeni parola", en: "New password" },
  "settings.users.cancel": { tr: "Vazgeç", en: "Cancel" },
  "settings.users.passwordReset": { tr: "Parola sıfırlandı.", en: "Password reset." },
  "settings.users.passwordHelp": {
    tr: "Parola en az {min} karakter olmalıdır.",
    en: "Password must be at least {min} characters.",
  },
  "settings.users.role.board": { tr: "Yönetim Kurulu", en: "Board" },
  "settings.users.role.ceo": { tr: "CEO", en: "CEO" },
  "settings.users.role.clevel": { tr: "C-Level", en: "C-Level" },
  "settings.users.role.dept_manager": { tr: "Departman Yöneticisi", en: "Department Manager" },
  "settings.users.role.risk_manager": { tr: "Risk Yöneticisi", en: "Risk Manager" },
  "settings.users.role.analyst": { tr: "Analist", en: "Analyst" },
  "settings.users.role.auditor": { tr: "Denetçi", en: "Auditor" },
  "settings.users.role.data_admin": { tr: "Veri Yöneticisi", en: "Data Administrator" },
  "settings.users.role.sys_admin": { tr: "Sistem Yöneticisi", en: "System Administrator" },
  "settings.users.role.owner": { tr: "Kurum Sahibi (tüm yetkiler)", en: "Owner (all permissions)" },
  "dataQuality.subtitle": {
    tr: "Entegrasyonlarda eşleştirilemeyen veya doğrulanamayan satırlar. Sessizce atılmaz; burada incelenir.",
    en: "Rows from integrations that could not be matched or validated. They are not silently dropped; they are reviewed here.",
  },
  "dataQuality.filterPending": { tr: "Bekleyen", en: "Pending" },
  "dataQuality.filterAll": { tr: "Tümü", en: "All" },
  "dataQuality.exportCsv": { tr: "CSV indir", en: "Download CSV" },
  "dataQuality.restrictedTitle": {
    tr: "Karantina kuyruğu veri yöneticisi yetkisi ister",
    en: "The quarantine queue requires data administrator access",
  },
  "dataQuality.restrictedBody": {
    tr: "Kalite skoru tüm yöneticilere açıktır; karantina kayıtlarını incelemek ve çözmek için veri yöneticisi rolü gerekir. Satırlar sessizce atılmaz, yetkili ekip tarafından ele alınır.",
    en: "The quality score is visible to every executive; reviewing and resolving quarantined rows requires the data administrator role. Rows are never silently dropped; the authorized team handles them.",
  },
  "dataQuality.truncated": { tr: "İlk {count} kayıt gösteriliyor; tamamı için CSV indirin.", en: "Showing the first {count} records; download the CSV for all of them." },
  "dataQuality.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "dataQuality.emptyPending": {
    tr: "Bekleyen karantina kaydı yok.",
    en: "No pending quarantine records.",
  },
  "dataQuality.emptyAll": {
    tr: "Karantina kaydı yok.",
    en: "No quarantine records.",
  },
  "dataQuality.noticeAcceptProposed": {
    tr: "Önerilen güçlü kimlik bağlantısı uygulandı.",
    en: "The proposed strong identity link was applied.",
  },
  "dataQuality.noticeKeepExisting": {
    tr: "Mevcut kimlik bağlantısı korunarak çakışma kapatıldı.",
    en: "The conflict was closed while keeping the existing identity link.",
  },
  "dataQuality.noticeResolved": { tr: "Kayıt çözüldü.", en: "Record resolved." },
  "dataQuality.noticeDiscarded": { tr: "Kayıt atıldı.", en: "Record discarded." },
  "dataQuality.errorUnauthorized": {
    tr: "Bu sayfa için oturum gerekir.",
    en: "This page requires an enterprise session.",
  },
  "dataQuality.errorForbidden": {
    tr: "Veri kalitesi görünümü için yetkiniz yok.",
    en: "You do not have permission to view data quality.",
  },
  "dataQuality.errorHttp": {
    tr: "İşlem başarısız (HTTP {status}).",
    en: "Operation failed (HTTP {status}).",
  },
  "dataQuality.errorNetwork": {
    tr: "Sunucuya ulaşılamadı.",
    en: "Could not reach the server.",
  },
  "dataQuality.errorLoadFailed": { tr: "Yükleme başarısız.", en: "Loading failed." },
  "dataQuality.actionApplyProposed": { tr: "Öneriyi uygula", en: "Apply proposal" },
  "dataQuality.actionKeepExisting": { tr: "Mevcudu koru", en: "Keep existing" },
  "dataQuality.actionResolved": { tr: "Çözüldü", en: "Resolved" },
  "dataQuality.actionDiscard": { tr: "At", en: "Discard" },
  "dataQuality.status.pending": { tr: "bekliyor", en: "pending" },
  "dataQuality.status.resolved": { tr: "çözüldü", en: "resolved" },
  "dataQuality.status.discarded": { tr: "atıldı", en: "discarded" },
  "alerts.subtitle": {
    tr: "Sektörünüze özel risk sinyalleri. Bir sinyali açarak kaynaklarını görebilir, durumunu değiştirebilir ve War Room'da not bırakabilirsiniz.",
    en: "Risk signals specific to your sector. Open a signal to see its sources, change its status, and leave a note in the War Room.",
  },
  "alerts.empty": { tr: "Sinyal bulunamadı.", en: "No signals found." },
  "alerts.loading": { tr: "Sinyaller yükleniyor…", en: "Loading signals…" },
  "alerts.loadFailed": {
    tr: "Sinyaller yüklenemedi. Bu, sinyal olmadığı anlamına gelmez; lütfen yeniden deneyin.",
    en: "Signals could not be loaded. This does not mean there are no signals; please try again.",
  },
  "alerts.retry": { tr: "Yeniden dene", en: "Try again" },
  "alerts.recommendedAction": { tr: "Önerilen aksiyon", en: "Recommended action" },
  "alerts.serviceType": { tr: "Hizmet türü:", en: "Service type:" },
  "alerts.customer": { tr: "Müşteri:", en: "Customer:" },
  "alerts.location": { tr: "Lokasyon:", en: "Location:" },
  "alerts.rootCause": { tr: "Kök neden:", en: "Root cause:" },
  "alerts.expectedImpact": { tr: "Beklenen etki:", en: "Expected impact:" },
  "alerts.confidence": { tr: "Güven seviyesi:", en: "Confidence:" },
  "alerts.confidenceValue": { tr: "%{value}", en: "{value}%" },
  "alerts.dataAsOf": { tr: "Veri güncelliği:", en: "Data as of:" },
  "alerts.sources": { tr: "Kaynaklar", en: "Sources" },
  "alerts.generateCaseDrafts": {
    tr: "KPI sinyallerinden karar taslağı oluştur",
    en: "Create decision drafts from KPI signals",
  },
  "alerts.generatingCaseDrafts": { tr: "Oluşturuluyor...", en: "Creating..." },
  "alerts.caseDraftResult": {
    tr: "{generated} yeni taslak, {existing} mevcut, {skipped} atlandı.",
    en: "{generated} new drafts, {existing} existing, {skipped} skipped.",
  },
  "alerts.caseDraftFailed": {
    tr: "Karar taslakları oluşturulamadı.",
    en: "Decision drafts could not be created.",
  },
  "alerts.caseDraftFailedHttp": {
    tr: "Karar taslakları oluşturulamadı (HTTP {status}).",
    en: "Decision drafts could not be created (HTTP {status}).",
  },
  "alerts.assignmentHeading": { tr: "Sorumlu ve SLA", en: "Owner & SLA" },
  "alerts.assignedTo": { tr: "Sorumlu", en: "Owner" },
  "alerts.assignee": { tr: "Atanacak kullanıcı", en: "Assigned user" },
  "alerts.chooseAssignee": { tr: "Kurum kullanıcısı seçin", en: "Choose an organization user" },
  "alerts.slaDeadline": { tr: "SLA son tarihi", en: "SLA deadline" },
  "alerts.slaDue": { tr: "Son tarih: {date}", en: "Due: {date}" },
  "alerts.slaOverdue": { tr: "SLA süresi geçti", en: "SLA overdue" },
  "alerts.assignmentSave": { tr: "Atamayı kaydet", en: "Save assignment" },
  "alerts.assignmentSaving": { tr: "Kaydediliyor…", en: "Saving…" },
  "alerts.assignmentClear": { tr: "Atamayı kaldır", en: "Clear assignment" },
  "alerts.assignmentSaved": { tr: "Sorumlu ve SLA kaydedildi.", en: "Owner and SLA saved." },
  "alerts.assignmentCleared": { tr: "Atama kaldırıldı.", en: "Assignment cleared." },
  "alerts.assignmentFailed": { tr: "Sorumlu ve SLA kaydedilemedi.", en: "Owner and SLA could not be saved." },
  "alerts.openDecisions": { tr: "Kararlar ekranını aç", en: "Open decisions" },
  "alerts.dbSignalNote": {
    tr: "Bu sinyal kayıtlı KPI gözlemlerinden deterministik olarak üretildi; durum yönetimi bu ekranda kalıcı değildir.",
    en: "This signal was produced deterministically from recorded KPI observations; status changes are not persisted on this screen.",
  },
  "alerts.warRoom": { tr: "Savaş odası", en: "War room" },
  "alerts.noNotes": { tr: "Henüz not yok.", en: "No notes yet." },
  "alerts.notePlaceholder": { tr: "Not ekle...", en: "Add a note..." },
  "alerts.noteSaveFailed": { tr: "War-room notu kaydedilemedi.", en: "Could not save the war-room note." },
  "alerts.statusFailed": { tr: "Sinyal durumu güncellenemedi (yetki veya bağlantı sorunu).", en: "Could not update the signal status (permission or connection problem)." },
  "alerts.send": { tr: "Gönder", en: "Send" },
  "alerts.you": { tr: "Siz", en: "You" },
  "alerts.evidenceRef": { tr: "{type} kaydı: {id}", en: "{type} record: {id}" },
  "alerts.severity.critical": { tr: "Kritik", en: "Critical" },
  "alerts.severity.warning": { tr: "Dikkat", en: "Warning" },
  "alerts.severity.info": { tr: "Bilgi", en: "Info" },
  "alerts.severity.healthy": { tr: "Sağlıklı", en: "Healthy" },
  "alerts.status.open": { tr: "Açık", en: "Open" },
  "alerts.status.resolved": { tr: "Normale döndü (otomatik çözüldü)", en: "Back to normal (auto-resolved)" },
  "alerts.status.handled": { tr: "Çözüldü", en: "Handled" },
  "alerts.status.snoozed": { tr: "Ertelendi", en: "Snoozed" },
  "alerts.status.escalated": { tr: "Yükseltildi", en: "Escalated" },
  "alerts.evidenceType.task": { tr: "Görev", en: "Task" },
  "alerts.evidenceType.complaint": { tr: "Şikâyet", en: "Complaint" },
  "alerts.evidenceType.deal": { tr: "Satış Fırsatı", en: "Deal" },
  "alerts.evidenceType.quality_issue": { tr: "Kalite Uygunsuzluğu", en: "Quality issue" },
  "alerts.evidenceType.service_request": { tr: "Hizmet Talebi", en: "Service request" },
  "alerts.evidenceType.contract": { tr: "Sözleşme", en: "Contract" },
  "alerts.rule.overdue_open_task": { tr: "Gecikmiş açık görev", en: "Overdue open task" },
  "alerts.rule.sla_risk_task": { tr: "SLA riski taşıyan görev", en: "Task at SLA risk" },
  "alerts.rule.unassigned_task": { tr: "Atanmamış görev", en: "Unassigned task" },
  "alerts.rule.team_capacity_overload": { tr: "Ekip kapasitesi aşımı", en: "Team capacity overload" },
  "alerts.rule.recurring_complaint": { tr: "Tekrarlayan şikâyet", en: "Recurring complaint" },
  "alerts.rule.stale_deal": { tr: "Hareketsiz satış fırsatı", en: "Stale deal" },
  "alerts.rule.renewal_without_activity": { tr: "Hareketsiz yenileme", en: "Renewal without activity" },
  "alerts.rule.overdue_periodic_service": { tr: "Gecikmiş periyodik hizmet", en: "Overdue periodic service" },
  "alerts.rule.recurring_quality_issue": { tr: "Tekrarlayan kalite sorunu", en: "Recurring quality issue" },
  "alerts.rule.stale_data_source": { tr: "Güncel olmayan veri kaynağı", en: "Stale data source" },
  "alerts.rule.unmatched_service_request": { tr: "Eşleşmemiş hizmet talebi", en: "Unmatched service request" },
  "alerts.rule.high_delay_critical_customer": { tr: "Kritik müşteride yüksek gecikme", en: "High delay for critical customer" },
  "alerts.serviceType.cleaning": { tr: "Temizlik", en: "Cleaning" },
  "alerts.serviceType.catering": { tr: "Yemek Hizmeti", en: "Catering" },
  "alerts.serviceType.pest_control": { tr: "Haşere Kontrolü", en: "Pest Control" },
  "alerts.serviceType.horeca": { tr: "HORECA Çözümleri", en: "HORECA Solutions" },
  "alerts.serviceType.property_mgmt": { tr: "Tesis Yönetimi", en: "Property Management" },
  "alerts.serviceType.office_mgmt": { tr: "Ofis Yönetimi", en: "Office Management" },
  "process.subtitle": {
    tr: "Entegrasyon olay günlüğünden gözlenen akış: geçiş hacimleri, medyan/P90 süreler ve darboğazlar. Hedef model karşılaştırması yapılmadığı için sapma iddiası içermez.",
    en: "Observed flow from the integration event log: transition volumes, median/P90 durations and bottlenecks. It makes no deviation claim because no target model comparison is performed.",
  },
  "process.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "process.errorHttp": {
    tr: "Süreç verisi yüklenemedi (HTTP {status}).",
    en: "Process data could not be loaded (HTTP {status}).",
  },
  "process.errorLoadFailed": { tr: "Yükleme başarısız.", en: "Loading failed." },
  "process.cardSubjects": { tr: "Özne", en: "Subjects" },
  "process.cardEvents": { tr: "Olay", en: "Events" },
  "process.cardTransitionTypes": { tr: "Geçiş türü", en: "Transition types" },
  "process.cardMedianCase": { tr: "Medyan vaka", en: "Median case" },
  "process.bottlenecksHeading": { tr: "Darboğazlar (P90)", en: "Bottlenecks (P90)" },
  "process.bottlenecksEmpty": {
    tr: "Darboğaz için yeterli geçiş verisi yok.",
    en: "Not enough transition data for a bottleneck.",
  },
  "process.bottleneckRow": {
    tr: "medyan {median} · P90 {p90} · {count} kez",
    en: "median {median} · P90 {p90} · {count} times",
  },
  "process.transitionsHeading": { tr: "Geçişler", en: "Transitions" },
  "process.colTransition": { tr: "Geçiş", en: "Transition" },
  "process.colCount": { tr: "Adet", en: "Count" },
  "process.colMedian": { tr: "Medyan", en: "Median" },
  "process.colP90": { tr: "P90", en: "P90" },
  "process.coverageHeading": { tr: "Kapsam ve kaynak", en: "Coverage and source" },
  "process.window": {
    tr: "Pencere: son {days} gün · okunan {read} olay · kullanılan {used} · öznesiz (dışlanan) {withoutSubject}",
    en: "Window: last {days} days · read {read} events · used {used} · without subject (excluded) {withoutSubject}",
  },
  "process.provenance": { tr: "Motor: {engine} · Kaynak: {source}", en: "Engine: {engine} · Source: {source}" },
  "process.evidence.high": { tr: "Yüksek kanıt", en: "High evidence" },
  "process.evidence.medium": { tr: "Orta kanıt", en: "Medium evidence" },
  "process.evidence.low": { tr: "Düşük kanıt", en: "Low evidence" },
  "process.duration.hours": { tr: "{value} sa", en: "{value} h" },
  "process.duration.minutes": { tr: "{value} dk", en: "{value} min" },
  "process.duration.seconds": { tr: "{value} sn", en: "{value} s" },
  "process.event.lead.created": { tr: "Potansiyel müşteri oluşturuldu", en: "Lead created" },
  "process.event.lead.opened": { tr: "Potansiyel müşteri açıldı", en: "Lead opened" },
  "process.event.lead.assigned": { tr: "Potansiyel müşteri atandı", en: "Lead assigned" },
  "process.event.lead.updated": { tr: "Potansiyel müşteri güncellendi", en: "Lead updated" },
  "process.event.lead.synced": { tr: "Potansiyel müşteri eşitlendi", en: "Lead synced" },
  "process.event.call.started": { tr: "Arama başladı", en: "Call started" },
  "process.event.call.completed": { tr: "Arama tamamlandı", en: "Call completed" },
  "process.event.call.finished": { tr: "Arama bitti", en: "Call finished" },
  "process.event.session.started": { tr: "Oturum başladı", en: "Session started" },
  "process.event.session.ended": { tr: "Oturum bitti", en: "Session ended" },
  "process.event.sale.started": { tr: "Satış başladı", en: "Sale started" },
  "process.event.sale.completed": { tr: "Satış tamamlandı", en: "Sale completed" },
  "process.event.department.snapshot": { tr: "Departman anlık görüntüsü", en: "Department snapshot" },
  "integrations.subtitle": {
    tr: "Sektörünüze uygun veri kaynaklarını buradan içeri aktarın veya bağlayın.",
    en: "Import or connect data sources suited to your sector here.",
  },
  "integrations.tab.ingestion": { tr: "Evrensel İçe Aktarma", en: "Universal Ingestion" },
  "integrations.tab.csv": { tr: "CSV İçe Aktarma", en: "CSV Import" },
  "integrations.tab.oauth": { tr: "OAuth", en: "OAuth" },
  "integrations.tab.webhook": { tr: "Webhook", en: "Webhook" },
  "integrations.tab.apiKeys": { tr: "API Anahtarları", en: "API Keys" },
  "integrations.errorUnknown": { tr: "Bilinmeyen hata.", en: "Unknown error." },
  "integrations.ingestion.description": {
    tr: "Rapor, e-posta veya tutanak metnini yapıştırın ya da bir metin/CSV/XLSX dosyası yükleyin — AI içindeki yapılandırılmış alanları çıkarsın. (PDF/görsel çıkarımı sonraki adım.)",
    en: "Paste a report, email or minutes text, or upload a text/CSV/XLSX file — let AI extract the structured fields inside. (PDF/image extraction comes next.)",
  },
  "integrations.ingestion.selectedFile": {
    tr: "Seçilen dosya: {name} (tablo AI'ya gönderilmeden önce ayrıştırılacak)",
    en: "Selected file: {name} (the sheet will be parsed before being sent to AI)",
  },
  "integrations.ingestion.placeholder": { tr: "Metni buraya yapıştırın...", en: "Paste text here..." },
  "integrations.ingestion.submit": { tr: "AI ile Çıkar →", en: "Extract with AI →" },
  "integrations.ingestion.submitting": { tr: "Çıkarılıyor…", en: "Extracting…" },
  "integrations.ingestion.noFields": {
    tr: "Yapılandırılmış alan bulunamadı.",
    en: "No structured fields found.",
  },
  "integrations.csv.description": {
    tr: "CRM/sisteminizden dışa aktardığınız veriyi bu şablona uyarlayıp yükleyin. AI, gerçek verinize dayanarak {sector} risk kategorilerini değerlendirecek.",
    en: "Adapt the data exported from your CRM/system to this template and upload it. AI will assess {sector} risk categories based on your real data.",
  },
  "integrations.csv.sectorFallback": { tr: "sektörünüz", en: "your sector" },
  "integrations.csv.reportTitle": { tr: "Günlük Analiz — {date} ({count} kritik bulgu)", en: "Daily Analysis — {date} ({count} critical findings)" },
  "integrations.csv.templatePeriodHeader": { tr: "Dönem", en: "Period" },
  "integrations.csv.downloadTemplate": { tr: "Şablon indir (.csv) ↓", en: "Download template (.csv) ↓" },
  "integrations.csv.periodLabel": { tr: "Dönem Etiketi", en: "Period Label" },
  "integrations.csv.periodPlaceholder": { tr: "Örn: Ocak 2026", en: "e.g. January 2026" },
  "integrations.csv.periodStart": { tr: "Başlangıç", en: "Start" },
  "integrations.csv.periodEnd": { tr: "Bitiş", en: "End" },
  "integrations.csv.preview": { tr: "{name} — önizleme", en: "{name} — preview" },
  "integrations.csv.assess": { tr: "AI ile Risk Değerlendirmesi Yap →", en: "Run AI Risk Assessment →" },
  "integrations.csv.assessing": { tr: "Değerlendiriliyor…", en: "Assessing…" },
  "integrations.csv.kpiSavedSuffix": {
    tr: " — Yine de verinizdeki {count} KPI kaydedildi ve ana sayfada görüntüleniyor.",
    en: " — Still, {count} KPIs from your data were saved and are shown on the home page.",
  },
  "integrations.csv.recommendation": { tr: "Öneri: {text}", en: "Recommendation: {text}" },
  "integrations.csv.savedPrefix": { tr: "Bu değerlendirme kaydedildi —", en: "This assessment was saved —" },
  "integrations.csv.savedLink": { tr: "Alerts sayfasında", en: "on the Alerts page" },
  "integrations.csv.savedSuffix": { tr: "görüntülenebilir.", en: "you can view it." },
  "integrations.bitrix24.demoBadge": { tr: "Bitrix24 uyumlu demo verisi", en: "Bitrix24-compatible demo data" },
  "integrations.bitrix24.connectedBadge": { tr: "Bitrix24 bağlantısı doğrulandı", en: "Bitrix24 connection verified" },
  "integrations.bitrix24.unconfiguredBadge": {
    tr: "Bitrix24 bağlantısı yapılandırılmamış",
    en: "Bitrix24 connection not configured",
  },
  "integrations.bitrix24.modeLine": { tr: "Mod: {mode} · Son senkron: {sync}", en: "Mode: {mode} · Last sync: {sync}" },
  "integrations.bitrix24.modeDemo": { tr: "Demo", en: "Demo" },
  "integrations.bitrix24.modeLive": { tr: "Yapılandırılmış", en: "Configured" },
  "integrations.bitrix24.notSynced": { tr: "Henüz senkronize edilmedi", en: "Not synced yet" },
  "integrations.bitrix24.companies": { tr: "Müşteriler", en: "Companies" },
  "integrations.bitrix24.deals": { tr: "Fırsatlar", en: "Deals" },
  "integrations.bitrix24.tasks": { tr: "Görevler", en: "Tasks" },
  "integrations.bitrix24.activities": { tr: "Aktiviteler", en: "Activities" },
  "integrations.bitrix24.users": { tr: "Kullanıcılar", en: "Users" },
  "integrations.bitrix24.serviceRequests": { tr: "Hizmet talepleri", en: "Service requests" },
  "integrations.bitrix24.complaints": { tr: "Şikâyetler", en: "Complaints" },
  "integrations.bitrix24.qualityRecords": { tr: "Kalite kayıtları", en: "Quality records" },
  "integrations.oauth.description": {
    tr: "{sector} için önerilen sistem bağlantıları. OAuth entegrasyonları henüz aktif değil — bağlantı kurulduğunda burada listelenecek.",
    en: "Recommended system connections for {sector}. OAuth integrations are not active yet — they will be listed here once connected.",
  },
  "integrations.oauth.soon": { tr: "Yakında", en: "Soon" },
  "integrations.oauth.connect": { tr: "Bağlan", en: "Connect" },
  "integrations.webhook.sessionRequired": {
    tr: "Webhook yapılandırması kurumsal oturum gerektirir.",
    en: "Webhook configuration requires an organization session.",
  },
  "integrations.webhook.configUnavailable": {
    tr: "Yapılandırma alınamadı.",
    en: "Configuration could not be loaded.",
  },
  "integrations.webhook.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "integrations.webhook.descriptionPrefix": {
    tr: "Bu uç",
    en: "This endpoint is",
  },
  "integrations.webhook.descriptionLive": { tr: "canlıdır", en: "live" },
  "integrations.webhook.descriptionSuffix": {
    tr: ": imzalı POST istekleri gerçek veri olarak kaydedilir, KPI'lar ayıklanır ve denetim günlüğüne işlenir. Güvenlik HMAC imzası, ±5 dakika zaman penceresi (replay koruması), idempotency anahtarı ve hız sınırı ile sağlanır.",
    en: ": signed POST requests are recorded as real data, KPIs are extracted and written to the audit log. Security is provided by an HMAC signature, a ±5 minute time window (replay protection), an idempotency key and rate limiting.",
  },
  "integrations.webhook.delivery": {
    tr: "Teslimat: {accepted} kabul / {total} deneme",
    en: "Delivery: {accepted} accepted / {total} attempts",
  },
  "integrations.webhook.endpointActive": { tr: "● uç aktif", en: "● endpoint active" },
  "integrations.webhook.urlLabel": { tr: "Webhook URL", en: "Webhook URL" },
  "integrations.webhook.secretLabel": { tr: "Gizli anahtar", en: "Secret key" },
  "integrations.webhook.show": { tr: "göster", en: "show" },
  "integrations.webhook.hide": { tr: "gizle", en: "hide" },
  "integrations.webhook.rotate": { tr: "yenile", en: "rotate" },
  "integrations.webhook.headersLabel": { tr: "Zorunlu başlıklar", en: "Required headers" },
  "integrations.webhook.exampleLabel": { tr: "ÖRNEK (Node.js)", en: "EXAMPLE (Node.js)" },
  "integrations.apiKeys.loadFailed": { tr: "Anahtarlar alınamadı.", en: "Keys could not be loaded." },
  "integrations.apiKeys.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "integrations.apiKeys.description": {
    tr: "Portal entegrasyonlarınızın kullanacağı API anahtarlarını buradan yönetin. Anahtar yalnızca oluşturulduğu anda tam olarak gösterilir.",
    en: "Manage the API keys your portal integrations will use here. A key is shown in full only at the moment it is created.",
  },
  "integrations.apiKeys.currentKeys": { tr: "Mevcut anahtarlar", en: "Existing keys" },
  "integrations.apiKeys.empty": { tr: "Henüz API anahtarı oluşturulmadı.", en: "No API key has been created yet." },
  "integrations.apiKeys.colName": { tr: "Ad", en: "Name" },
  "integrations.apiKeys.colPrefix": { tr: "Önek", en: "Prefix" },
  "integrations.apiKeys.colScopes": { tr: "Kapsam", en: "Scopes" },
  "integrations.apiKeys.colLastUsed": { tr: "Son kullanım", en: "Last used" },
  "integrations.apiKeys.colStatus": { tr: "Durum", en: "Status" },
  "integrations.apiKeys.neverUsed": { tr: "Hiç kullanılmadı", en: "Never used" },
  "integrations.apiKeys.revoked": { tr: "İptal edildi", en: "Revoked" },
  "integrations.apiKeys.active": { tr: "Aktif", en: "Active" },
  "integrations.apiKeys.revoking": { tr: "iptal ediliyor…", en: "revoking…" },
  "integrations.apiKeys.revoke": { tr: "iptal et", en: "revoke" },
  "integrations.apiKeys.newKey": { tr: "Yeni anahtar", en: "New key" },
  "integrations.apiKeys.namePlaceholder": {
    tr: "Anahtar adı (örn: Portal Entegrasyonu)",
    en: "Key name (e.g. Portal Integration)",
  },
  "integrations.apiKeys.create": { tr: "Anahtar Oluştur →", en: "Create Key →" },
  "integrations.apiKeys.creating": { tr: "Oluşturuluyor…", en: "Creating…" },
  "integrations.apiKeys.createFailed": { tr: "Anahtar oluşturulamadı.", en: "Key could not be created." },
  "integrations.apiKeys.scope.events_write": { tr: "olay gönderimi", en: "event submission" },
  "integrations.apiKeys.scope.read_advisors": { tr: "danışman verisi okuma", en: "read advisor data" },
  "integrations.apiKeys.scope.read_all": { tr: "tüm veriyi okuma", en: "read all data" },
  "dataQuality.score.heading": { tr: "Kalite skoru", en: "Quality score" },
  "dataQuality.score.filterLabel": { tr: "Metrik", en: "Metric" },
  "dataQuality.score.allMetrics": { tr: "Tüm metrikler", en: "All metrics" },
  "dataQuality.score.overall": { tr: "Genel skor", en: "Overall score" },
  "dataQuality.score.worst": { tr: "En zayıf: {dimension}", en: "Weakest: {dimension}" },
  "dataQuality.score.noData": { tr: "Yeterli veri yok", en: "Not enough data" },
  "dataQuality.score.sample": { tr: "{count} örneklem", en: "{count} samples" },
  "dataQuality.score.total": { tr: "Toplam {count} satır", en: "{count} rows total" },
  "dataQuality.score.sampled": {
    tr: "İlk {count} satır üzerinden hesaplandı.",
    en: "Calculated over the first {count} rows.",
  },
  "dataQuality.score.error": {
    tr: "Kalite skoru yüklenemedi.",
    en: "Quality score could not be loaded.",
  },
  "dataQuality.score.dimension.completeness": { tr: "Tamlık", en: "Completeness" },
  "dataQuality.score.dimension.validity": { tr: "Geçerlilik", en: "Validity" },
  "dataQuality.score.dimension.uniqueness": { tr: "Tekillik", en: "Uniqueness" },
  "dataQuality.score.dimension.freshness": { tr: "Tazelik", en: "Freshness" },
  "reports.subtitle": {
    tr: "Tüm KPI'lar ve otomatik üretilen günlük analizler burada.",
    en: "All KPIs and automatically generated daily analyses are here.",
  },
  "reports.dailyHeading": { tr: "Günlük analiz raporları", en: "Daily analysis reports" },
  "reports.empty": {
    tr: "Henüz kaydedilmiş rapor yok. Veri Kaynakları'ndan veri yükleyip risk değerlendirmesi yaptığınızda ya da Analiz sayfasında \"Rapor olarak kaydet\" dediğinizde buraya eklenir.",
    en: "No saved reports yet. They are added here when you upload data and run a risk assessment in Data Sources, or choose \"Save as report\" on the Analysis page.",
  },
  "dashboard.routeLoading": { tr: "Sayfa yükleniyor…", en: "Loading page…" },
  "reports.loading": { tr: "Raporlar yükleniyor…", en: "Loading reports…" },
  "reports.loadFailed": {
    tr: "Kayıtlı raporlar yüklenemedi. Bu, rapor olmadığı anlamına gelmez; lütfen yeniden deneyin.",
    en: "Saved reports could not be loaded. This does not mean there are no reports; please try again.",
  },
  "reports.retry": { tr: "Yeniden dene", en: "Try again" },
  "reports.downloadPdf": { tr: "PDF olarak indir", en: "Download as PDF" },
  "reports.delete": { tr: "Sil", en: "Delete" },
  "reports.deleteFailed": { tr: "Rapor silinemedi (yetki veya bağlantı sorunu).", en: "Could not delete the report (permission or connection problem)." },
  "reports.deleteConfirm": { tr: "Bu rapor silinsin mi? Bu işlem geri alınamaz.", en: "Delete this report? This cannot be undone." },
  "reports.printHeader": { tr: "ABYS — Rapor", en: "ABYS — Report" },
  "reports.percent": { tr: "%{value}", en: "{value}%" },
  "reports.kpi.heading": { tr: "Tüm KPI'lar", en: "All KPIs" },
  "reports.kpi.serverSourceHint": { tr: "KPI geçmişi, senkronize edilmiş kurumsal veri kaynaklarından oluşturulur. Kaydedilmiş analiz raporları aşağıda listelenir.", en: "KPI history is built from synchronized enterprise data sources. Saved analysis reports are listed below." },
  "reports.kpi.source": {
    tr: "Kaynak: {file} · {start} – {end}",
    en: "Source: {file} · {start} – {end}",
  },
  "reports.counselor.heading": { tr: "Satış danışmanları ({count})", en: "Sales counselors ({count})" },
  "reports.counselor.colName": { tr: "Danışman", en: "Counselor" },
  "reports.counselor.colAssigned": { tr: "Atanan", en: "Assigned" },
  "reports.counselor.colSales": { tr: "Satış", en: "Sales" },
  "reports.counselor.colAmount": { tr: "Tutar", en: "Amount" },
  "reports.counselor.assignedLabel": { tr: "Atanan Başvuru", en: "Assigned Leads" },
  "reports.counselor.salesLabel": { tr: "Satış Sayısı", en: "Sales Count" },
  "reports.counselor.amountLabel": { tr: "Satış Tutarı", en: "Sales Amount" },
  "reports.counselor.conversionLabel": { tr: "Dönüşüm Oranı", en: "Conversion Rate" },
  "reports.status.open": { tr: "açık", en: "open" },
  "reports.status.in_progress": { tr: "devam ediyor", en: "in progress" },
  "reports.status.done": { tr: "tamamlandı", en: "done" },
  "ledger.exportCsv": { tr: "CSV indir", en: "Download CSV" },
  "trace.link": { tr: "Karar izi", en: "Decision trace" },
  "trace.title": { tr: "Veriden sonuca uçtan uca iz", en: "End-to-end trace from data to outcome" },
  "trace.subtitle": { tr: "Her adım gerçek bir kayda bağlıdır; bulunmayan adımlar açıkça belirtilir.", en: "Every step links to a real record; missing steps are named explicitly." },
  "trace.back": { tr: "Karar defterine dön", en: "Back to decision ledger" },
  "trace.loading": { tr: "İz yükleniyor...", en: "Loading trace..." },
  "trace.loadFailed": { tr: "Karar izi yüklenemedi.", en: "Could not load the decision trace." },
  "trace.notFound": { tr: "Bu vaka veya karar bulunamadı.", en: "This case or decision was not found." },
  "trace.summaryMissing": { tr: "Eksik adımlar: {steps}", en: "Missing steps: {steps}" },
  "trace.summaryComplete": { tr: "Zincir eksiksiz.", en: "The chain is complete." },
  "trace.step.data": { tr: "1. Veri", en: "1. Data" },
  "trace.step.signals": { tr: "2. Sinyal", en: "2. Signal" },
  "trace.step.forecast": { tr: "3. Tahmin anlık görüntüsü", en: "3. Forecast snapshot" },
  "trace.step.case": { tr: "4. Karar vakası", en: "4. Decision case" },
  "trace.step.decision": { tr: "5. İnsan kararı ve ölçüm planı", en: "5. Human decision and measurement plan" },
  "trace.step.action": { tr: "6. Aksiyon", en: "6. Action" },
  "trace.step.outcome": { tr: "7. Sonuç ölçümü", en: "7. Outcome measurement" },
  "trace.step.calibration": { tr: "8. Kalibrasyon etkisi", en: "8. Calibration effect" },
  "trace.missing.no_dataset": { tr: "Veri kaydı bağlı değil (veri seti/gözlem bulunamadı).", en: "No data record linked (no dataset/observation found)." },
  "trace.missing.no_signal": { tr: "Bu vakaya bağlı sinyal yok.", en: "No signal is linked to this case." },
  "trace.missing.no_forecast": { tr: "Bu KPI için vakadan önce kaydedilmiş tahmin yok.", en: "No forecast snapshot was saved for this KPI before the case." },
  "trace.missing.no_decision": { tr: "Henüz insan kararı verilmedi.", en: "No human decision has been recorded yet." },
  "trace.missing.decision_not_accepted": { tr: "Karar kabul edilmedi: ölçüm planı ve aksiyon yok.", en: "Decision was not accepted: no measurement plan or action." },
  "trace.missing.no_plan": { tr: "Bu karar için ölçüm planı kaydedilmemiş.", en: "No measurement plan was recorded for this decision." },
  "trace.missing.plan_awaiting_baseline": { tr: "Plan: başlangıç değeri bekleniyor.", en: "Plan: waiting for a baseline value." },
  "trace.missing.plan_no_measurable_kpi": { tr: "Plan: ölçülebilir KPI'ya bağlanamadı.", en: "Plan: could not be tied to a measurable KPI." },
  "trace.missing.no_action": { tr: "Aksiyon oluşturulmadı.", en: "No action was created." },
  "trace.missing.not_measured": { tr: "Henüz ölçülmedi.", en: "Not measured yet." },
  "trace.missing.not_measured_due": { tr: "Ölçüm zamanı geldi, henüz ölçülmedi.", en: "Measurement is due but has not been recorded." },
  "trace.missing.no_outcome_no_calibration_effect": { tr: "Kalibrasyon bilgisi yok.", en: "No calibration information." },
  "trace.f.id": { tr: "Kayıt", en: "Record" },
  "trace.f.dataset": { tr: "Veri seti", en: "Dataset" },
  "trace.f.observation": { tr: "Gözlem", en: "Observation" },
  "trace.f.severity": { tr: "Önem", en: "Severity" },
  "trace.f.status": { tr: "Durum", en: "Status" },
  "trace.f.rawConfidence": { tr: "Ham güven", en: "Raw confidence" },
  "trace.f.confidence": { tr: "Kalibre güven", en: "Calibrated confidence" },
  "trace.f.rawUnknown": { tr: "ham güven kayıtlı değil", en: "raw confidence not recorded" },
  "trace.f.choice": { tr: "Karar", en: "Choice" },
  "trace.f.decidedBy": { tr: "Karar veren", en: "Decided by" },
  "trace.f.at": { tr: "Zaman", en: "Time" },
  "trace.f.kpi": { tr: "KPI", en: "KPI" },
  "trace.f.baseline": { tr: "Başlangıç değeri", en: "Baseline" },
  "trace.f.direction": { tr: "İyileşme yönü", en: "Improvement direction" },
  "trace.f.measureAfter": { tr: "Ölçüm zamanı", en: "Measure after" },
  "trace.f.owner": { tr: "Sahip", en: "Owner" },
  "trace.f.dueAt": { tr: "Vade", en: "Due" },
  "trace.f.before": { tr: "Önce", en: "Before" },
  "trace.f.after": { tr: "Sonra", en: "After" },
  "trace.f.delta": { tr: "Değişim", en: "Change" },
  "trace.f.result": { tr: "Sonuç", en: "Result" },
  "trace.f.method": { tr: "Yöntem", en: "Method" },
  "trace.step.interim": { tr: "Ara değerlendirme (resmî sonuç değil)", en: "Interim evaluation (not an official result)" },
  "trace.interim.note": { tr: "Resmî ölçüm tarihinden ({date}) önceki veriyle hesaplandı. Kaydedilmez ve kalibrasyona sayılmaz; resmî sonuç bu tarihten sonraki gözlemle ölçülür.", en: "Computed from data before the official measurement date ({date}). It is not recorded and does not count toward calibration; the official result uses an observation after that date." },
  "trace.interim.none": { tr: "Ara değerlendirme için aksiyon sonrası KPI gözlemi henüz yok.", en: "No KPI observation after the action yet for an interim evaluation." },
  "trace.interim.unavailable": { tr: "Ara değerlendirme hesaplanamadı ({reason}).", en: "Interim evaluation could not be computed ({reason})." },
  "trace.f.phase": { tr: "Ölçüm türü", en: "Measurement type" },
  "trace.f.phaseOfficial": { tr: "Resmî ölçüm", en: "Official measurement" },
  "trace.f.phaseInterim": { tr: "Ara değerlendirme", en: "Interim evaluation" },
  "trace.method.kpiBeforeAfter": { tr: "Eylem oluşturulmadan önceki ve eylem tamamlandıktan sonraki son KPI gözlemleri karşılaştırıldı; yön kayıtlı KPI eşiklerinden türetildi. Bu, gözlenen değişimdir; eylemin nedensel etkisi kanıtlanmamıştır.", en: "The latest KPI observations before the action was created and after it was completed were compared; direction comes from the recorded KPI thresholds. This is an observed change; the action's causal effect is not proven." },
  "trace.f.model": { tr: "Model", en: "Model" },
  "trace.f.range": { tr: "P10 / P50 / P90", en: "P10 / P50 / P90" },
  "trace.f.horizon": { tr: "Ufuk", en: "Horizon" },
  "trace.f.bucket": { tr: "Güven kovası", en: "Confidence bucket" },
  "trace.f.bucketSamples": { tr: "Kovadaki ölçülmüş sonuç", en: "Measured outcomes in bucket" },
  "trace.f.improvedRate": { tr: "Gözlenen iyileşme oranı", en: "Observed improvement rate" },
  "trace.f.atCreation": { tr: "Vaka oluşturulurken", en: "At case creation" },
  "trace.f.outcomeCounted": { tr: "Bu karar kovaya sayılıyor", en: "This decision counts toward the bucket" },
  "trace.f.outcomeNotCounted": { tr: "Sonuç ölçülmediği için bu karar henüz kovaya sayılmıyor", en: "No measured outcome yet, so this decision is not counted in the bucket" },
  "trace.f.linkNote": { tr: "Bağ: aynı KPI etiketi, vakadan önceki en yeni anlık görüntü (doğrudan kayıt bağı yok).", en: "Link: same KPI label, latest snapshot before the case (no direct record link)." },
  "trace.f.verified": { tr: "Doğrulanmış KPI ölçümü", en: "Verified KPI measurement" },
  "trace.f.declared": { tr: "İnsan beyanı (KPI ile doğrulanmadı)", en: "Human-declared (not verified by KPI)" },
  "trace.f.noRecord": { tr: "Kayıt yok", en: "No record" },
  "trace.dir.lower_is_better": { tr: "düşük daha iyi", en: "lower is better" },
  "trace.dir.higher_is_better": { tr: "yüksek daha iyi", en: "higher is better" },
  "trace.sev.critical": { tr: "kritik", en: "critical" },
  "trace.sev.warning": { tr: "uyarı", en: "warning" },
  "trace.sev.info": { tr: "bilgi", en: "info" },
  "trace.st.open": { tr: "açık", en: "open" },
  "trace.st.resolved": { tr: "çözüldü", en: "resolved" },
  "trace.st.acknowledged": { tr: "görüldü", en: "acknowledged" },
  "trace.st.decided": { tr: "karara bağlandı", en: "decided" },
  "trace.st.dismissed": { tr: "kapatıldı", en: "dismissed" },
  "trace.st.in_progress": { tr: "yürütülüyor", en: "in progress" },
  "trace.st.done": { tr: "tamamlandı", en: "done" },
  "trace.st.cancelled": { tr: "iptal", en: "cancelled" },
  "trace.f.manualDataset": { tr: "Manuel KPI girişi", en: "Manual KPI entry" },
  "trace.f.fileDataset": { tr: "KPI dosya yüklemesi", en: "KPI file upload" },
  "trace.res.improved": { tr: "iyileşti", en: "improved" },
  "trace.res.unchanged": { tr: "değişmedi", en: "unchanged" },
  "trace.res.worsened": { tr: "kötüleşti", en: "worsened" },
  "trace.choice.accepted": { tr: "kabul", en: "accepted" },
  "trace.choice.rejected": { tr: "red", en: "rejected" },
  "trace.choice.modified": { tr: "değiştirilerek kabul", en: "modified" },
  "audit.exportCsv": { tr: "CSV indir", en: "Download CSV" },
  "forecast.exportCsv": { tr: "Kalibrasyonu CSV indir", en: "Download calibration CSV" },
  "decisions.subtitle": { tr: "ABYS operasyonel veriyi kanıt zinciri, güven skoru, karşı senaryo ve kısıt-farkındalıklı seçeneklerle karar vakalarına dönüştürür. Karar sizde kalır — sistem her kararı hafızasına işler.", en: "ABYS turns operational data into decision cases with an evidence chain, confidence score, counterfactual and constraint-aware options. The decision stays with you — the system records every decision in its memory." },
  "decisions.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "decisions.casesLoading": { tr: "Karar vakaları yükleniyor…", en: "Loading decision cases…" },
  "decisions.casesLoadFailed": {
    tr: "Karar vakaları yüklenemedi. Bu, vaka olmadığı anlamına gelmez; lütfen yeniden deneyin.",
    en: "Decision cases could not be loaded. This does not mean there are no cases; please try again.",
  },
  "decisions.casesRetry": { tr: "Yeniden dene", en: "Try again" },
  "decisions.noOpenCases": { tr: "Açık karar vakası yok. Operasyonel veri girerek yeni analiz çalıştırın.", en: "No open decision cases. Run a new analysis by entering operational data." },
  "decisions.closeAnalyzer": { tr: "Analiz panelini kapat", en: "Close the analysis panel" },
  "decisions.openAnalyzer": { tr: "Yeni analiz çalıştır", en: "Run new analysis" },
  "decisions.caseCounts": { tr: "Açık vaka: {open} · karara bağlanan: {decided}", en: "Open cases: {open} · decided: {decided}" },
  "decisions.savedNotice": { tr: "Karar kaydedildi: {title}", en: "Decision saved: {title}" },
  "decisions.savedNoticeAction": { tr: "Sorumlu aksiyon oluşturuldu ve karar denetim kaydına işlendi.", en: "An accountable action was created and the decision was written to the audit log." },
  "decisions.savedNoticeRejected": { tr: "Ret kararı gerekçesiyle denetim kaydına işlendi; aksiyon oluşturulmadı.", en: "The rejection was written to the audit log with its reason; no action was created." },
  "decisions.savedNoticeRecorded": { tr: "Karar gerekçesiyle denetim kaydına işlendi.", en: "The decision was written to the audit log with its reason." },
  "decisions.savedNoticeActionsLink": { tr: "Aksiyonları gör", en: "View actions" },
  "decisions.savedNoticeDismiss": { tr: "Bildirimi kapat", en: "Dismiss notice" },
  "decisions.defaultUser": { tr: "Kullanıcı", en: "User" },
  "decisions.decidedHeading": { tr: "Karara bağlanan vakalar", en: "Decided cases" },
  "decisions.decidedBadge": { tr: "✓ karar verildi", en: "✓ decided" },
  "decisions.unknownError": { tr: "Bilinmeyen hata.", en: "Unknown error." },
  "decisions.analyzer.dataHeading": { tr: "Operasyonel veri", en: "Operational data" },
  "decisions.analyzer.dataPlaceholder": { tr: "Sistem export'u, vardiya raporu, operasyon notları... ABYS ham veriyi okur, uydurma sayı üretmez.", en: "System export, shift report, operations notes... ABYS reads raw data and never invents numbers." },
  "decisions.analyzer.constraintsHeading": { tr: "Canlı kısıt modeli ({count})", en: "Live constraint model ({count})" },
  "decisions.analyzer.constraintsHint": { tr: "ABYS aksiyon önermeden önce bu kısıtlara bakar — sahada uygulanamayacak seçenek önermez.", en: "ABYS checks these constraints before recommending an action — it will not suggest something that cannot be applied in the field." },
  "decisions.analyzer.deleteConstraint": { tr: "Kısıtı sil", en: "Delete constraint" },
  "decisions.analyzer.newConstraint": { tr: "Yeni kısıt", en: "New constraint" },
  "decisions.analyzer.addConstraint": { tr: "+ Kısıt ekle", en: "+ Add constraint" },
  "decisions.analyzer.running": { tr: "ABYS analiz ediyor...", en: "ABYS is analyzing..." },
  "decisions.analyzer.run": { tr: "Analiz et", en: "Analyze" },
  "decisions.analyzer.busyHint": { tr: "Yerel model çalışıyor — veri makinenizden çıkmıyor. Bu birkaç dakika sürebilir.", en: "The local model is running — data never leaves your machine. This can take a few minutes." },
  "decisions.analyzer.noData": { tr: "Analiz için operasyonel veri girin ya da bir senaryo seçin.", en: "Enter operational data or pick a scenario to analyze." },
  "decisions.severity.critical": { tr: "Kritik", en: "Critical" },
  "decisions.severity.warning": { tr: "Dikkat", en: "Warning" },
  "decisions.severity.info": { tr: "Bilgi", en: "Info" },
  "decisions.severity.healthy": { tr: "Sağlıklı", en: "Healthy" },
  "decisions.cancel": { tr: "Vazgeç", en: "Cancel" },
  "decisions.yes": { tr: "Evet", en: "Yes" },
  "decisions.no": { tr: "Hayır", en: "No" },
  "decisions.causal.heading": { tr: "Kök neden zinciri", en: "Root cause chain" },
  "decisions.causal.count": { tr: "({count})", en: "({count})" },
  "decisions.causal.addLink": { tr: "+ bağlantı ekle", en: "+ add link" },
  "decisions.causal.empty": { tr: "Henüz kök neden bağlantısı eklenmedi.", en: "No root-cause links added yet." },
  "decisions.causal.loadFailed": { tr: "Kök neden zinciri yüklenemedi.", en: "Root cause chain could not be loaded." },
  "decisions.causal.addFailed": { tr: "Bağlantı eklenemedi.", en: "Link could not be added." },
  "decisions.causal.methodUnset": { tr: "Yöntem belirtilmedi", en: "Method not specified" },
  "decisions.causal.dataQuality": { tr: "veri kalitesi {level}", en: "data quality {level}" },
  "decisions.causal.uncertainty": { tr: "belirsizlik {level}", en: "uncertainty {level}" },
  "decisions.causal.confidenceUnit": { tr: "% güven", en: "% confidence" },
  "decisions.causal.methodAria": { tr: "Kanıt yöntemi", en: "Evidence method" },
  "decisions.causal.sampleAria": { tr: "Örneklem", en: "Sample size" },
  "decisions.causal.dataQualityAria": { tr: "Veri kalitesi", en: "Data quality" },
  "decisions.causal.uncertaintyAria": { tr: "Belirsizlik", en: "Uncertainty" },
  "decisions.causal.notePlaceholder": { tr: "Not (isteğe bağlı)", en: "Note (optional)" },
  "decisions.causal.addButton": { tr: "Bağlantı ekle", en: "Add link" },
  "decisions.causal.fromPlaceholder": { tr: "Neden (A)", en: "Cause (A)" },
  "decisions.causal.toPlaceholder": { tr: "Sonuç (B)", en: "Effect (B)" },
  "decisions.causal.suggestionsHeading": { tr: "Öncül ilişki adayları", en: "Upstream association candidates" },
  "decisions.causal.suggestionsDisclaimer": { tr: "Aynı veri seti/varlıkta tekrarlayan zaman sırası ilişkileri. Nedensellik kanıtı değildir.", en: "Repeated time-order associations within the same dataset/entity. Not causal proof." },
  "decisions.causal.lagDays": { tr: "ortalama {days} gün önce", en: "avg. {days} days earlier" },
  "decisions.causal.addSuggestion": { tr: "Gözlem olarak ekle", en: "Add as observed" },
  "decisions.causal.associationRate": { tr: "%{rate} eşleşme", en: "%{rate} association" },
  "decisions.trace.button": { tr: "🔍 Kökeni göster", en: "🔍 Show provenance" },
  "decisions.trace.title": { tr: "Kanıt kökeni", en: "Evidence provenance" },
  "decisions.trace.close": { tr: "Kapat", en: "Close" },
  "decisions.trace.loadFailed": { tr: "İzlenebilirlik verisi yüklenemedi.", en: "Traceability data could not be loaded." },
  "decisions.trace.modelRun": { tr: "Model koşusu", en: "Model run" },
  "decisions.trace.provider": { tr: "Sağlayıcı:", en: "Provider:" },
  "decisions.trace.policy": { tr: "Politika:", en: "Policy:" },
  "decisions.trace.duration": { tr: "Süre:", en: "Duration:" },
  "decisions.trace.outputValid": { tr: "Çıktı geçerli mi:", en: "Output valid:" },
  "decisions.trace.noRecord": { tr: "Kayıt yok.", en: "No record." },
  "decisions.trace.derived": { tr: "Bu vakadan doğanlar", en: "Derived from this case" },
  "decisions.trace.decision": { tr: "Karar:", en: "Decision:" },
  "decisions.trace.reason": { tr: "Gerekçe: {reason}", en: "Rationale: {reason}" },
  "decisions.trace.outcome": { tr: "Sonuç:", en: "Outcome:" },
  "decisions.trace.action": { tr: "Aksiyon:", en: "Action:" },
  "decisions.trace.auditEvents": { tr: "Denetim olayları", en: "Audit events" },
  "decisions.relation.observed_correlation": { tr: "Gözlemlenen korelasyon", en: "Observed correlation" },
  "decisions.relation.inferred": { tr: "Çıkarım", en: "Inference" },
  "decisions.relation.expert_confirmed": { tr: "Uzman onaylı", en: "Expert-confirmed" },
  "decisions.relation.data_confirmed": { tr: "Veri ile doğrulanmış", en: "Data-confirmed" },
  "decisions.relation.disputed": { tr: "Tartışmalı", en: "Disputed" },
  "decisions.causalMethod.randomized_controlled_trial": { tr: "Randomize kontrollü deney", en: "Randomized controlled trial" },
  "decisions.causalMethod.quasi_experimental": { tr: "Yarı deneysel", en: "Quasi-experimental" },
  "decisions.causalMethod.difference_in_differences": { tr: "Farkların farkı", en: "Difference in differences" },
  "decisions.causalMethod.instrumental_variable": { tr: "Araç değişken", en: "Instrumental variable" },
  "decisions.causalMethod.regression_adjustment": { tr: "Regresyon düzeltmesi", en: "Regression adjustment" },
  "decisions.causalMethod.observational": { tr: "Gözlemsel", en: "Observational" },
  "decisions.causalMethod.expert_judgment": { tr: "Uzman görüşü", en: "Expert judgment" },
  "decisions.level.high": { tr: "Yüksek", en: "High" },
  "decisions.level.medium": { tr: "Orta", en: "Medium" },
  "decisions.level.low": { tr: "Düşük", en: "Low" },
  "decisions.options.noAction": { tr: "Aksiyon alınmadı", en: "No action taken" },
  "decisions.options.saveFailed": { tr: "Karar kaydedilemedi.", en: "Decision could not be saved." },
  "decisions.impact.toggle": {
    tr: "Beklenen ekonomik etki (opsiyonel)",
    en: "Expected economic impact (optional)",
  },
  "decisions.impact.value": { tr: "Beklenen değer", en: "Expected value" },
  "decisions.impact.currency": { tr: "Para birimi (AZN)", en: "Currency (AZN)" },
  "decisions.impact.low": { tr: "Alt sınır", en: "Low bound" },
  "decisions.impact.high": { tr: "Üst sınır", en: "High bound" },
  "decisions.impact.hint": {
    tr: "Karar anında girilen değer, sonuç ölçümüyle Karar Değeri Defteri'nde karşılaştırılır.",
    en: "The value entered at decision time is reconciled with the measured outcome in the Decision Value Ledger.",
  },
  "decisions.impact.valueInvalid": { tr: "Beklenen değer sayı olmalı.", en: "Expected value must be a number." },
  "decisions.impact.currencyInvalid": {
    tr: "Para birimi üç harfli ISO kodu olmalı (örn. AZN).",
    en: "Currency must be a three-letter ISO code (e.g. AZN).",
  },
  "decisions.impact.rangeInvalid": {
    tr: "Alt sınır ≤ beklenen değer ≤ üst sınır olmalı.",
    en: "Low bound ≤ expected value ≤ high bound.",
  },
  "decisions.choice.accepted": { tr: "Öneri kabul edildi", en: "Recommendation accepted" },
  "decisions.choice.rejected": { tr: "Öneri reddedildi", en: "Recommendation rejected" },
  "decisions.choice.modified": { tr: "Değiştirilerek uygulandı", en: "Applied with changes" },
  "decisions.options.feasibleHeading": { tr: "Uygulanabilir seçenekler — kısıt kontrolünden geçti", en: "Feasible options — passed constraint check" },
  "decisions.options.noFeasible": { tr: "Mevcut kısıtlar altında uygulanabilir seçenek bulunamadı — kısıt modelini gözden geçirin.", en: "No feasible option under the current constraints — review the constraint model." },
  "decisions.options.infeasibleSummary": { tr: "Kısıtlara takılan {count} seçenek (gerekçesiyle)", en: "{count} options blocked by constraints (with reasons)" },
  "decisions.options.acceptRecommended": { tr: "✓ Öneriyi kabul et", en: "✓ Accept recommendation" },
  "decisions.options.reject": { tr: "Reddet", en: "Reject" },
  "decisions.options.orPickAnother": { tr: "ya da yukarıdan farklı bir seçenek seçin", en: "or pick a different option above" },
  "decisions.options.willAccept": { tr: "Öneri kabul edilecek:", en: "The recommendation will be accepted:" },
  "decisions.options.willApplyOther": { tr: "Farklı seçenekle uygulanacak:", en: "A different option will be applied:" },
  "decisions.options.willReject": { tr: "Öneri reddedilecek, aksiyon alınmayacak.", en: "The recommendation will be rejected and no action taken." },
  "decisions.options.reasonOptional": { tr: "Gerekçe (isteğe bağlı) — ABYS bundan öğrenir", en: "Rationale (optional) — ABYS learns from it" },
  "decisions.options.reasonRequired": { tr: "Gerekçe (zorunlu) — ABYS bir daha aynı hatayı yapmasın diye nedeninizi kaydeder", en: "Rationale (required) — ABYS records your reason so it does not repeat the mistake" },
  "decisions.options.save": { tr: "Kararı kaydet", en: "Save decision" },
  "decisions.options.infeasibleBadge": { tr: "Uygulanamaz", en: "Not applicable" },
  "decisions.options.recommendedBadge": { tr: "★ ABYS önerisi", en: "★ ABYS recommendation" },
  "decisions.options.constraint": { tr: "Kısıt: {note}", en: "Constraint: {note}" },
  "decisions.options.feasibility": { tr: "Uygulanabilirlik:", en: "Feasibility:" },
  "decisions.options.tradeoff": { tr: "Trade-off:", en: "Trade-off:" },
  "decisions.options.expectedOutcome": { tr: "Beklenen sonuç:", en: "Expected outcome:" },
  "decisions.options.detailHide": { tr: "detay −", en: "details −" },
  "decisions.options.detailShow": { tr: "detay +", en: "details +" },
  "decisions.options.select": { tr: "Bunu seç", en: "Select this" },
  "decisions.recommended": { tr: "Önerilen:", en: "Recommended:" },
  "decisions.collapse": { tr: "kapat −", en: "close −" },
  "decisions.expand": { tr: "incele +", en: "inspect +" },
  "decisions.percent": { tr: "%{value}", en: "{value}%" },
  "decisions.evidenceHeading": { tr: "Kanıt zinciri ({count})", en: "Evidence chain ({count})" },
  "decisions.evidenceSource": { tr: "Kaynak: {source}", en: "Source: {source}" },
  "decisions.assumptionsHeading": { tr: "Varsayımlar", en: "Assumptions" },
  "decisions.historicalHeading": { tr: "Geçmişle karşılaştırma", en: "Comparison with history" },
  "decisions.counterfactualHeading": { tr: "Karşı senaryo — Aksiyon alınmazsa", en: "Counterfactual — If no action is taken" },
  "decisions.projectedImpact": { tr: "Tahmini etki:", en: "Projected impact:" },
  "decisions.timeHorizon": { tr: "Zaman ufku:", en: "Time horizon:" },
  "decisions.stateUpdateFailed": { tr: "Karar durumu güncellenemedi.", en: "Decision status could not be updated." },
  "decisions.alternativesHeading": { tr: "Alternatifler (A/B/C)", en: "Alternatives (A/B/C)" },
  "decisions.statusLine": { tr: "Durum: {status} · karar kaydı sunucu oturumuna bağlıdır.", en: "Status: {status} · the decision record is bound to the server session." },
  "decisions.state.approve": { tr: "Onayla", en: "Approve" },
  "decisions.state.review": { tr: "İncelemeye al", en: "Send to review" },
  "decisions.state.defer": { tr: "Ertele / reddet", en: "Defer / reject" },
  "decisions.reliability.verified": { tr: "Doğrulanmış veri", en: "Verified data" },
  "decisions.reliability.estimated": { tr: "Tahmini", en: "Estimated" },
  "decisions.reliability.unknown": { tr: "Bilinmiyor", en: "Unknown" },
  "decisions.confidenceHeading": { tr: "Güven skoru", en: "Confidence score" },
  "decisions.calibration.measured": {
    tr: "Geçmişte bu güven düzeyinde ({outcomes} sonuç) iyileşme",
    en: "Historically at this confidence level ({outcomes} outcomes) improvement",
  },
  "decisions.calibration.rate": { tr: "%{value}", en: "{value}%" },
  "decisions.calibration.adjusted": { tr: "· düzeltilmiş güven %{value}", en: "· adjusted confidence {value}%" },
  "decisions.calibration.insufficient": {
    tr: "Kalibrasyon için kanıt yetersiz",
    en: "Not enough evidence for calibration",
  },
  "decisions.calibration.bucketInfo": {
    tr: " · bu kovada {outcomes}/{threshold} sonuç",
    en: " · this bucket has {outcomes}/{threshold} outcomes",
  },
  "decisions.calibration.overconfident": {
    tr: "geçmişte bu güven düzeyi fazla iyimser çıktı",
    en: "this confidence level proved over-optimistic historically",
  },
  "decisions.calibration.aligned": {
    tr: "geçmişte bu güven düzeyi tutarlı çıktı",
    en: "this confidence level proved aligned historically",
  },
  "decisions.calibration.underconfident": {
    tr: "geçmişte bu güven düzeyi temkinli kaldı",
    en: "this confidence level stayed cautious historically",
  },
  "discovery.subtitle": { tr: "Bağlı sistemlerin yapısından sektör, alt sektör ve iş modeli çıkarımı; kanıtlarla ve güven düzeyiyle. KPI önerileri yalnızca gerekli alanlar mevcutsa kullanılabilir sayılır.", en: "Inference of sector, subsector and business model from connected systems, with evidence and confidence. KPI suggestions count as available only when the required fields exist." },
  "discovery.loadFailed": { tr: "Keşif analizi yüklenemedi.", en: "Discovery analysis could not be loaded." },
  "discovery.loadFailedHttp": { tr: "Keşif analizi yüklenemedi (HTTP {status}).", en: "Discovery analysis could not be loaded (HTTP {status})." },
  "discovery.analyzing": { tr: "Analiz ediliyor…", en: "Analyzing…" },
  "discovery.priorityRange": { tr: "Kaynak öncelikleri 1–1000 arasında tam sayı olmalı.", en: "Source priorities must be integers between 1 and 1000." },
  "discovery.priorityUnique": { tr: "Kaynak öncelikleri birbirinden farklı olmalı.", en: "Source priorities must be distinct." },
  "discovery.selectPack": { tr: "Onaylamak için bir sektör paketi seçin.", en: "Select an industry pack to confirm." },
  "discovery.profileCurrent": { tr: "Bu veri kümesi için onaylı profil zaten güncel.", en: "The confirmed profile is already current for this dataset." },
  "discovery.confirmFailed": { tr: "Onaylama başarısız.", en: "Confirmation failed." },
  "discovery.confirmFailedHttp": { tr: "Onaylama başarısız (HTTP {status}).", en: "Confirmation failed (HTTP {status})." },
  "discovery.primaryHeading": { tr: "Birincil sınıflandırma", en: "Primary classification" },
  // Sektör sınıflandırmasının güveni; karar vakası "Güven"inden farklı kavram, adıyla ayrılır.
  "discovery.confidence": { tr: "Sınıflandırma güveni %{value}", en: "Classification confidence {value}%" },
  "discovery.subsectorPrefix": { tr: "Alt sektör: {label} · ", en: "Subsector: {label} · " },
  "discovery.score": { tr: "Skor {score}/100", en: "Score {score}/100" },
  "discovery.requiresConfirmation": { tr: "Güven düşük veya sınıflandırmalar birbirine yakın. Yönetici onayı gerekir; ABYS bu sınıflandırmayı kritik bir varsayım olarak otomatik uygulamaz.", en: "Confidence is low or the classifications are close. Manager approval is required; ABYS does not apply this classification automatically as a critical assumption." },
  "discovery.diversified": { tr: "Birden fazla iş kolu sinyali var; holding/çok iş kollu yapı olarak değerlendirilmeli.", en: "Multiple lines-of-business signals exist; treat it as a holding/multi-business structure." },
  "discovery.evidenceHeading": { tr: "Kanıtlar", en: "Evidence" },
  "discovery.noEvidence": { tr: "Yapısal sinyal bulunamadı.", en: "No structural signal found." },
  "discovery.noSignal": { tr: "Henüz sınıflandırma için yeterli yapısal sinyal yok.", en: "Not enough structural signal to classify yet." },
  "discovery.connectLink": { tr: "Sistem Bağlantıları", en: "System Connections" },
  "discovery.connectHintBefore": { tr: "üzerinden ERP/CRM bağlayın veya", en: "connect an ERP/CRM there or" },
  "discovery.kpiLink": { tr: "KPI Verisi", en: "KPI Data" },
  "discovery.connectHintAfter": { tr: "ekleyin.", en: "add some." },
  "discovery.contextHeading": { tr: "İş bağlamı", en: "Business context" },
  "discovery.confirmedProfile": { tr: "Onaylı profil v{version}: {pack} v{packVersion}", en: "Confirmed profile v{version}: {pack} v{packVersion}" },
  "discovery.noConfirmedProfile": { tr: "Henüz onaylanmış iş profili yok. Aşağıdaki seçim yalnızca öneridir.", en: "No confirmed business profile yet. The selection below is a suggestion only." },
  "discovery.confirmedAt": { tr: "Onay: {at} · Sınıflandırma güveni %{confidence}{subsector}", en: "Confirmed: {at} · Classification confidence {confidence}%{subsector}" },
  "discovery.confirmedSubsector": { tr: " · Alt sektör {id}", en: " · Subsector {id}" },
  "discovery.profileStale": { tr: "Kaynak veri, onaylı profilden sonra değişti. Yeni sınıflandırmayı gözden geçirip profili yeniden onaylayın; eski profil sessizce güncellenmez.", en: "Source data changed after the confirmed profile. Review the new classification and re-confirm; the old profile is never updated silently." },
  "discovery.versionedBadge": { tr: "sürümlü · denetlenebilir", en: "versioned · auditable" },
  "discovery.packLabel": { tr: "Sektör paketi", en: "Industry pack" },
  "discovery.packPlaceholder": { tr: "Seçin", en: "Select" },
  "discovery.subsectorLabel": { tr: "Alt sektör (isteğe bağlı)", en: "Subsector (optional)" },
  "discovery.subsectorGeneral": { tr: "Genel", en: "General" },
  "discovery.confirmHint": { tr: "Onay, seçili paketin KPI tanımlarını kayıt defterine ekler. Elle yazılmış aynı adlı tanımlar korunur.", en: "Confirmation adds the selected pack's KPI definitions to the registry. Manually written definitions with the same name are preserved." },
  "discovery.confirming": { tr: "Onaylanıyor…", en: "Confirming…" },
  "discovery.confirm": { tr: "Profili onayla ve KPI’ları etkinleştir", en: "Confirm profile and enable KPIs" },
  "discovery.alternativesHeading": { tr: "Alternatif sınıflandırmalar", en: "Alternative classifications" },
  "discovery.kpiHeading": { tr: "Önerilen KPI çerçevesi", en: "Suggested KPI framework" },
  "discovery.kpiEmpty": { tr: "Sınıflandırma oluşmadığı için KPI önerisi yok.", en: "No KPI suggestion because no classification was produced." },
  "discovery.colStatus": { tr: "Durum", en: "Status" },
  "discovery.colFormula": { tr: "Formül", en: "Formula" },
  "discovery.colObserved": { tr: "Gözlem", en: "Observed" },
  "discovery.colMissing": { tr: "Eksik alanlar", en: "Missing fields" },
  "discovery.observedLine": {
    tr: "{count} gözlem · son {value}",
    en: "{count} observations · latest {value}",
  },
  "discovery.observedInvalid": {
    tr: "{count} geçersiz değer",
    en: "{count} invalid values",
  },
  "discovery.observedNone": { tr: "Henüz hesaplanmadı", en: "Not computed yet" },
  "discovery.observedManual": { tr: "Manuel tanım", en: "Manual definition" },
  "discovery.conceptsHeading": { tr: "Ortak iş kavramları", en: "Common business concepts" },
  "discovery.conceptsHint": {
    tr: "Sektör paketinden bağımsız; yalnızca gözlenen alan ve varlık adlarından çıkarıldı.",
    en: "Independent of industry packs; derived only from observed entity and field names.",
  },
  "discovery.conceptsCoverage": {
    tr: "{count} kavram · {evidence} kanıt satırı",
    en: "{count} concepts · {evidence} evidence rows",
  },
  "discovery.modelsHeading": { tr: "Olası iş modelleri", en: "Possible business models" },
  "discovery.modelsEmpty": {
    tr: "Kavram kanıtı iş modeli önerisi için yeterli değil.",
    en: "Concept evidence is not enough for a business model suggestion.",
  },
  "discovery.modelNote": {
    tr: "Kavram kombinasyonuna dayalı öneridir; doğrulanmış sektör değildir.",
    en: "Suggestions based on concept combinations; not a verified sector.",
  },
  "discovery.draftHeading": { tr: "Keşif taslağı", en: "Discovery draft" },
  "discovery.draftBadge": { tr: "Taslak", en: "Draft" },
  "discovery.draftHint": {
    tr: "Katalogda güvenilir karşılığı olmayan veri için saklanır. Doğrulanmış profil değildir; KPI aktive etmez ve otomatik hesaplamaya girmez.",
    en: "Stored for data without a reliable catalog match. It is not a verified profile, activates no KPIs and never feeds automatic calculation.",
  },
  "discovery.draftExists": {
    tr: "Taslak v{version} · güven %{confidence} · {at}",
    en: "Draft v{version} · confidence {confidence}% · {at}",
  },
  "discovery.draftProposal": {
    tr: "{fields} alan · {entities} varlık · {concepts} kavram · {models} iş modeli önerisi",
    en: "{fields} fields · {entities} entities · {concepts} concepts · {models} business model suggestions",
  },
  "discovery.draftStale": {
    tr: "Veri değişti; taslak güncel değil. Yeni taslak oluşturabilirsiniz.",
    en: "Data changed; the draft is stale. You can create a new draft.",
  },
  "discovery.draftEmpty": {
    tr: "Kısmi kanıta dayalı taslak oluşturabilirsiniz; yönetici onayı gerekir.",
    en: "You can create a draft based on partial evidence; manager acknowledgement is required.",
  },
  "discovery.draftAck": {
    tr: "Kısmi kanıtı inceledim; taslak oluşturulsun.",
    en: "I reviewed the partial evidence; create a draft.",
  },
  "discovery.draftCreate": { tr: "Taslak oluştur", en: "Create draft" },
  "discovery.draftCreating": { tr: "Oluşturuluyor...", en: "Creating..." },
  "discovery.draftCreated": {
    tr: "Taslak v{version} oluşturuldu; onaylanmış profil değildir.",
    en: "Draft v{version} created; it is not a confirmed profile.",
  },
  "discovery.draftCurrent": {
    tr: "Taslak güncel; yeni sürüm oluşturulmadı.",
    en: "The draft is current; no new version was created.",
  },
  "discovery.draftNeedAck": {
    tr: "Taslak için kısmi kanıtı onaylamalısınız.",
    en: "You must acknowledge the partial evidence to create a draft.",
  },
  "discovery.draftFailed": { tr: "Taslak oluşturulamadı.", en: "Could not create the draft." },
  "discovery.draftFailedHttp": { tr: "Taslak oluşturulamadı (HTTP {status}).", en: "Could not create the draft (HTTP {status})." },
  "discovery.availability.available": { tr: "Kullanılabilir", en: "Available" },
  "discovery.availability.partial": { tr: "Kısmi", en: "Partial" },
  "discovery.availability.unavailable": { tr: "Veri yok", en: "No data" },
  "discovery.kpiEntityScope": { tr: "Varlık: {entity}", en: "Entity: {entity}" },
  "discovery.kpiSplitScope": { tr: "Dağınık alanlar: {entities}", en: "Split fields: {entities}" },
  "discovery.kpiNonNumeric": { tr: "Sayısal değil: {fields}", en: "Not numeric: {fields}" },
  "discovery.schemaHeading": { tr: "Gözlenen kanonik şema", en: "Observed canonical schema" },
  "discovery.schemaEmpty": { tr: "Bağlı kaynaklardan eşlenmiş alan yok.", en: "No mapped fields from connected sources." },
  "discovery.recordCount": { tr: "({count} kayıt)", en: "({count} records)" },
  "discovery.graphHeading": { tr: "Semantik grafik temeli", en: "Semantic graph foundation" },
  "discovery.graphCounts": { tr: "{nodes} düğüm · {edges} ilişki", en: "{nodes} nodes · {edges} relationships" },
  "discovery.unresolved": { tr: "{count} referans hedefi kaynakta çözülemedi.", en: "{count} reference targets could not be resolved at the source." },
  "discovery.multiSource": { tr: "Çok kaynaklı varlık", en: "Multi-source entity" },
  "discovery.strongIdentity": { tr: "Güçlü kimlik", en: "Strong identity" },
  "discovery.sourceScoped": { tr: "Kaynağa özgü", en: "Source-scoped" },
  "discovery.graphEmpty": { tr: "Grafik için kanonik kayıt yok.", en: "No canonical records for the graph." },
  "discovery.goldenHeading": { tr: "Altın kayıt kontrolü", en: "Golden record check" },
  "discovery.goldenEmpty": { tr: "Çok kaynaklı kanonik varlık henüz yok.", en: "No multi-source canonical entity yet." },
  "discovery.goldenMeta": { tr: "{entity} · {sources} kaynak · {records} kayıt", en: "{entity} · {sources} sources · {records} records" },
  "discovery.conflicts": { tr: "{count} çelişki", en: "{count} conflicts" },
  "discovery.consistent": { tr: "Tutarlı", en: "Consistent" },
  "discovery.policyApplied": { tr: "Onaylı kaynak güven sırası uygulanıyor.", en: "Approved source trust order applied." },
  "discovery.freshnessApplied": { tr: "Kaynak güncelliği kullanılıyor.", en: "Source freshness used." },
  "discovery.goldenNote": { tr: "Kaynak kayıtları değiştirilmez; alan seçimi ve kaynağı izlenebilir biçimde raporlanır.", en: "Source records are not modified; field selection and its source are reported traceably." },
  "discovery.policyHeading": { tr: "Altın kayıt güven sırası", en: "Golden record trust order" },
  "discovery.policyHint": { tr: "Alan çakıştığında düşük sayılı kaynak önce gelir. Kaynak kayıtları değiştirilmez.", en: "When fields conflict the lower-numbered source wins. Source records are not modified." },
  "discovery.policyEntityAria": { tr: "Altın kayıt varlık türü", en: "Golden record entity type" },
  "discovery.policyNoSources": { tr: "Bu varlık türü için kaynak konnektör yok. Önce Sistem Bağlantıları ekranından bir kaynak tanımlayın.", en: "No source connector for this entity type. Define a source in System Connections first." },
  "discovery.sourceMeta": { tr: "{id} · konfig v{version}{policy}", en: "{id} · config v{version}{policy}" },
  "discovery.sourcePolicyUpdated": { tr: " · son güncelleme {by} / {at}", en: " · last update {by} / {at}" },
  "discovery.sourceNoPolicy": { tr: " · henüz onaylı sıra yok", en: " · no approved order yet" },
  "discovery.priorityLabel": { tr: "Öncelik", en: "Priority" },
  "discovery.policySaving": { tr: "Kaydediliyor…", en: "Saving…" },
  "discovery.policySave": { tr: "Güven sırasını onayla", en: "Approve trust order" },
  "discovery.policySaved": { tr: "{entity} için kaynak güven sırası kaydedildi.", en: "Source trust order saved for {entity}." },
  "discovery.policySaveFailed": { tr: "Politika kaydedilemedi (HTTP {status}).", en: "Trust order could not be saved (HTTP {status})." },
  "discovery.twinHeading": { tr: "Dijital ikiz · Durum", en: "Digital twin · State" },
  "discovery.twinAsOf": { tr: "Geçmiş an", en: "Historical as-of" },
  "discovery.twinEmpty": { tr: "Kurumsal durum projeksiyonu henüz oluşmadı.", en: "The enterprise state projection does not exist yet." },
  "discovery.twinCanonical": { tr: "Kanonik varlık", en: "Canonical entities" },
  "discovery.twinOrders": { tr: "Sipariş", en: "Orders" },
  // İkizin kendi durum uyarıları (veri tazeliği, konnektör, kritik KPI, kapsam);
  // risk motorunun açık sinyal sayısı değildir — Komuta Merkezi/Ask ile çelişmesin.
  "discovery.twinRisks": { tr: "İkiz durum uyarısı", en: "Twin state alerts" },
  "discovery.twinNoFinancials": { tr: "Sınıflandırılmış finansal tutar yok.", en: "No classified financial amounts." },
  "discovery.twinFinancialLine": { tr: "{currency}: sipariş {orders} · fatura {invoices}", en: "{currency}: orders {orders} · invoices {invoices}" },
  "discovery.twinUnclassified": { tr: "{count} tutar para birimi olmadığı için toplama katılmadı.", en: "{count} amounts were excluded from totals because they have no currency." },
  "discovery.twinHistorical": { tr: "Geçmiş görünüm: {at} · ", en: "Historical view: {at} · " },
  "discovery.twinCurrent": { tr: "Güncel görünüm · ", en: "Current view · " },
  "discovery.twinAge": { tr: "Veri yaşı: {age}", en: "Data age: {age}" },
  "discovery.twinMinutes": { tr: "{value} dk", en: "{value} min" },
  "discovery.twinStale": { tr: " · eşik aşıldı", en: " · threshold exceeded" },
  "discovery.twinFresh": { tr: " · taze", en: " · fresh" },
  "discovery.inputsHeading": { tr: "Girdiler", en: "Inputs" },
  "discovery.inputsEntities": { tr: "Varlık kayıtları:", en: "Entity records:" },
  "discovery.inputsNone": { tr: "yok", en: "none" },
  "discovery.inputsSummary": { tr: "Eşlenmiş alan: {fields} · KPI etiketi: {labels} · Kayıtlı sektör: {sector}", en: "Mapped fields: {fields} · KPI labels: {labels} · Registered sector: {sector}" },
  "discovery.missingHeading": { tr: "Eksik bilgi", en: "Missing information" },
  "discovery.catalogLine": { tr: "Katalog: {list}", en: "Catalog: {list}" },
  "kpiDrafts.pending": { tr: "{count} KPI taslağı oluşturuldu — onay bekliyor", en: "{count} KPI drafts created — awaiting approval" },
  "kpiDrafts.reviewLink": { tr: "KPI taslaklarını incele ve onayla", en: "Review and approve KPI drafts" },
  "kpiDrafts.confirmedMessage": { tr: "Profil v{version} onaylandı; {created} KPI taslağı oluşturuldu (onay bekliyor), {preserved} mevcut tanım korundu.", en: "Profile v{version} confirmed; {created} KPI drafts created (awaiting approval), {preserved} existing definitions preserved." },
  "kpiDrafts.provenanceNote": { tr: "Taslaklar onaylanan iş profilinden/sektör paketinden türetildi; doğrulama ve insan onayı olmadan izleme ve sinyallere katılmaz.", en: "Drafts are derived from the confirmed business profile / industry pack; they do not feed monitoring or signals until validated and approved by a person." },
  "kpiDrafts.otherPack": { tr: "{count} taslak önceki sektör paketinden kaldı; onaylı profile ait olmadığı için onay listesine alınmadı.", en: "{count} drafts remain from a previous industry pack; they are not listed for approval because they do not belong to the confirmed profile." },
  "organization.subtitle": { tr: "Oturumunuzun bağlı olduğu organizasyon ağacı ve konsolide açık iş yükü. Kapsam sunucu oturumundan belirlenir.", en: "The organization tree your session belongs to and the consolidated open workload. Scope comes from the server session." },
  "organization.sessionRequired": { tr: "Bu sayfa için oturum gerekir.", en: "This page requires a session." },
  "organization.forbidden": { tr: "Organizasyon görünümü için yetkiniz yok.", en: "You are not authorized for the organization view." },
  "organization.loadFailed": { tr: "Yükleme başarısız.", en: "Loading failed." },
  "organization.loadFailedHttp": { tr: "Organizasyon verisi yüklenemedi (HTTP {status}).", en: "Organization data could not be loaded (HTTP {status})." },
  "organization.consolidationLoading": { tr: "Konsolide sayılar yükleniyor…", en: "Loading consolidated figures…" },
  "organization.consolidationLoadFailed": {
    tr: "Konsolide sayılar yüklenemedi; sıfır olarak gösterilmiyor. Lütfen yeniden deneyin.",
    en: "Consolidated figures could not be loaded; they are not shown as zero. Please try again.",
  },
  "organization.consolidationLoadFailedHttp": {
    tr: "Konsolide sayılar yüklenemedi (HTTP {status}); sıfır olarak gösterilmiyor.",
    en: "Consolidated figures could not be loaded (HTTP {status}); they are not shown as zero.",
  },
  "organization.retry": { tr: "Yeniden dene", en: "Try again" },
  "organization.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "organization.empty": { tr: "Organizasyon kaydı bulunamadı.", en: "No organization records found." },
  "organization.topDecisions": { tr: "Bugünün öncelikli kararları", en: "Today's priority decisions" },
  "organization.confidence": { tr: "Güven: %{value}", en: "Confidence: {value}%" },
  "organization.rootBadge": { tr: "KÖK", en: "Root" },
  "organization.totals.signals": { tr: "Açık risk", en: "Open risks" },
  "organization.totals.decisions": { tr: "Açık karar", en: "Open decisions" },
  "organization.totals.actions": { tr: "Açık aksiyon", en: "Open actions" },
  "organization.totals.overdue": { tr: "Gecikmiş aksiyon", en: "Overdue actions" },
  "organization.metric.signals": { tr: "Risk:", en: "Risk:" },
  "organization.metric.decisions": { tr: "Karar:", en: "Decision:" },
  "organization.metric.actions": { tr: "Aksiyon:", en: "Action:" },
  "organization.metric.overdue": { tr: "Gecikmiş:", en: "Overdue:" },
  "organization.severity.critical": { tr: "Kritik", en: "Critical" },
  "organization.severity.high": { tr: "Yüksek", en: "High" },
  "organization.severity.medium": { tr: "Orta", en: "Medium" },
  "organization.severity.low": { tr: "Düşük", en: "LOW" },
  "organization.kind.group": { tr: "Holding", en: "Group" },
  "organization.kind.company": { tr: "Şirket", en: "Company" },
  "organization.kind.branch": { tr: "Şube", en: "Branch" },
  "storeOverview.heading": { tr: "Mağaza ağı", en: "Store network" },
  "storeOverview.eyebrow": { tr: "Kurumsal görünüm", en: "Organization overview" },
  "storeOverview.locationsListed": { tr: "mağaza listelendi", en: "locations listed" },
  "storeOverview.locationsTitle": { tr: "Mağazalarınız", en: "Your locations" },
  "storeOverview.selected": { tr: "Seçili mağaza", en: "Selected location" },
  "storeOverview.store": { tr: "Mağaza", en: "Store" },
  "storeOverview.noCode": { tr: "Kod tanımlanmamış", en: "No code assigned" },
  "storeOverview.code": { tr: "Mağaza kodu", en: "Store code" },
  "storeOverview.noParent": { tr: "Üst şirket bilgisi yok", en: "No parent company" },
  "storeOverview.recordedWorkload": { tr: "Kayıtlı iş yükü", en: "Recorded workload" },
  "storeOverview.selectHint": { tr: "Ayrıntılarını görüntülemek için bir mağaza seçin.", en: "Select a location to view its details." },
  "storeOverview.tableTitle": { tr: "Mağaza karşılaştırması", en: "Location comparison" },
  "storeOverview.tableDescription": { tr: "Erişiminiz olan tüm mağazaların kayıtlı durumları.", en: "Recorded status for every location you can access." },
  "storeOverview.description": { tr: "Tüm mağazalarınızı ve kayıtlı açık iş yükünü birlikte görüntüleyin.", en: "View all your stores and their recorded open workload together." },
  "storeOverview.count": { tr: "Mağaza sayısı", en: "Stores" },
  "storeOverview.signals": { tr: "Açık risk/sinyal", en: "Open risks/signals" },
  "storeOverview.decisions": { tr: "Açık karar", en: "Open decisions" },
  "storeOverview.actions": { tr: "Açık aksiyon", en: "Open actions" },
  "storeOverview.overdue": { tr: "Gecikmiş aksiyon", en: "Overdue actions" },
  "storeOverview.parent": { tr: "Şirket / üst birim", en: "Company / parent" },
  "storeOverview.nameCode": { tr: "Mağaza / kod", en: "Store / code" },
  "storeOverview.country": { tr: "Ülke", en: "Country" },
  "storeOverview.currency": { tr: "Para birimi", en: "Currency" },
  "storeOverview.detail": { tr: "Seçili mağaza ayrıntıları", en: "Selected store details" },
  "storeOverview.select": { tr: "Mağazayı seç", en: "Select store" },
  "storeOverview.loading": { tr: "Mağaza ağı yükleniyor…", en: "Loading store network…" },
  "storeOverview.empty": { tr: "Gösterilecek mağaza veya şirket bulunamadı.", en: "No stores or companies to display." },
  "storeOverview.forbidden": { tr: "Mağaza ağına erişim için gerekli izniniz yok.", en: "You do not have permission to view the store network." },
  "storeOverview.sessionRequired": { tr: "Mağaza ağı için oturum açmanız gerekiyor.", en: "Sign in to view the store network." },
  "storeOverview.migration": { tr: "Şube hiyerarşisi Migration 18 onayı bekliyor. Onaylanana kadar mağaza ağı kullanılamıyor.", en: "The branch hierarchy is awaiting Migration 18 approval. The store network is unavailable until it is approved." },
  "storeOverview.error": { tr: "Mağaza ağı yüklenemedi. Yeniden deneyin.", en: "The store network could not be loaded. Try again." },
  "storeOverview.retry": { tr: "Yeniden dene", en: "Retry" },
  "storeOverview.search": {
    tr: "Mağaza, kod veya şirket ara",
    en: "Search store, code or company",
  },
  "storeOverview.sort": { tr: "Sırala", en: "Sort" },
  "storeOverview.sortName": { tr: "Mağaza adı", en: "Store name" },
  "storeOverview.sortSignals": { tr: "Açık risk", en: "Open risks" },
  "storeOverview.sortOverdue": { tr: "Gecikmiş aksiyon", en: "Overdue actions" },
  "storeOverview.noMatches": {
    tr: "Aramanızla eşleşen mağaza yok.",
    en: "No stores match your search.",
  },
  "options.subtitle": { tr: "Seçenekleri birden fazla kriterde puanlayın. Sonuç: ağırlıklı sıralama ve ağırlıktan bağımsız Pareto sınırı. Hiçbir seçenek tek doğru cevap olarak dayatılmaz.", en: "Score the options across several criteria. The result is a weighted ranking plus a weight-independent Pareto frontier. No option is pushed as the single right answer." },
  "options.criteriaHeading": { tr: "Kriterler", en: "Criteria" },
  "options.addCriterion": { tr: "+ Kriter", en: "+ Criterion" },
  "options.criterionName": { tr: "Kriter adı", en: "Criterion name" },
  "options.direction": { tr: "Yön", en: "Direction" },
  "options.higherIsBetter": { tr: "Yüksek iyi", en: "Higher is better" },
  "options.lowerIsBetter": { tr: "Düşük iyi", en: "Lower is better" },
  "options.weight": { tr: "Ağırlık", en: "Weight" },
  "options.remove": { tr: "Kaldır", en: "Remove" },
  "options.optionsHeading": { tr: "Seçenekler", en: "Options" },
  "options.addOption": { tr: "+ Seçenek", en: "+ Option" },
  "options.colOption": { tr: "Seçenek", en: "Option" },
  "options.optionName": { tr: "Seçenek adı", en: "Option name" },
  "options.reset": { tr: "Sıfırla", en: "Reset" },
  "options.evaluating": { tr: "Değerlendiriliyor…", en: "Evaluating…" },
  "options.evaluate": { tr: "Değerlendir", en: "Evaluate" },
  "options.evaluateFailed": { tr: "Değerlendirme başarısız.", en: "Evaluation failed." },
  "options.optimizeFailed": { tr: "Optimizasyon başarısız.", en: "Optimization failed." },
  "options.evaluateFailedHttp": { tr: "Değerlendirme başarısız (HTTP {status}).", en: "Evaluation failed (HTTP {status})." },
  "options.newOptionLabel": { tr: "Seçenek {letter}", en: "Option {letter}" },
  "options.newAllocationLabel": { tr: "Tahsis {n}", en: "Allocation {n}" },
  "options.optimizeFailedHttp": { tr: "Optimizasyon başarısız (HTTP {status}).", en: "Optimization failed (HTTP {status})." },
  "options.resultHeading": { tr: "Sonuç — Ağırlıklı sıralama", en: "Result — Weighted ranking" },
  "options.colScore": { tr: "Skor", en: "Score" },
  "options.colPareto": { tr: "Pareto", en: "Pareto" },
  "options.colBestWorst": { tr: "En güçlü / zayıf", en: "Strongest / weakest" },
  "options.dominatedBy": { tr: "Baskın: {list}", en: "Dominated by: {list}" },
  "options.onFrontier": { tr: "Sınırda", en: "On frontier" },
  "options.allocationHeading": { tr: "Kaynak tahsisi · Optimizasyon", en: "Resource allocation · Optimization" },
  "options.allocationDescription": { tr: "Kapasiteleri ve birim tüketimleri tanımlayın. Çözücü yalnızca verilen sayısal model altında en yüksek toplam katkıyı arar.", en: "Define capacities and per-unit consumption. The solver only searches for the highest total contribution under the given numeric model." },
  "options.addAllocation": { tr: "+ Tahsis", en: "+ Allocation" },
  "options.colAllocation": { tr: "Tahsis", en: "Allocation" },
  "options.colMin": { tr: "Min", en: "Min" },
  "options.colMax": { tr: "Maks", en: "Max" },
  "options.colUnitValue": { tr: "Birim değer", en: "Unit value" },
  "options.perUnit": { tr: "{unit}/birim", en: "{unit}/unit" },
  "options.allocationName": { tr: "Tahsis adı", en: "Allocation name" },
  "options.optimizing": { tr: "Optimize ediliyor…", en: "Optimizing…" },
  "options.optimize": { tr: "Optimal tahsisi hesapla", en: "Compute optimal allocation" },
  "options.statusOptimal": { tr: "Optimal tahsis", en: "Optimal allocation" },
  "options.statusFeasible": { tr: "Uygulanabilir tahsis (arama sınırı)", en: "Feasible allocation (search limit)" },
  "options.statusInfeasible": { tr: "Uygulanabilir tahsis yok", en: "No feasible allocation" },
  "options.infeasibleLine": { tr: "{resource}: gereken {required} / kapasite {capacity}", en: "{resource}: required {required} / capacity {capacity}" },
  "options.allocationLine": { tr: "{label}: {units} birim · {value} {unit}", en: "{label}: {units} units · {value} {unit}" },
  "options.methodLine": { tr: "{method} · {nodes} düğüm", en: "{method} · {nodes} nodes" },
  "advisors.subtitle": { tr: "Portal iş olaylarından deterministik hesaplanan aktif/boşta süreleri, müdahale hızı ve satış döngüsü.", en: "Active/idle time, response speed and sales cycle computed deterministically from portal work events." },
  "advisors.loadFailed": { tr: "Danışman verileri alınamadı.", en: "Advisor data could not be loaded." },
  "advisors.loadFailedHttp": {
    tr: "Danışman verileri alınamadı (HTTP {status}); boş liste olarak gösterilmiyor.",
    en: "Advisor data could not be loaded (HTTP {status}); it is not shown as an empty list.",
  },
  "advisors.forbidden": { tr: "Danışman analitiği için yetkiniz yok.", en: "You are not authorized for advisor analytics." },
  "advisors.rateLimited": { tr: "Çok fazla istek gönderildi; lütfen biraz sonra yeniden deneyin.", en: "Too many requests; please try again shortly." },
  "advisors.retry": { tr: "Yeniden dene", en: "Try again" },
  "advisors.timelineFailed": { tr: "Zaman çizelgesi alınamadı.", en: "Timeline could not be loaded." },
  "advisors.timelineFailedHttp": {
    tr: "Zaman çizelgesi alınamadı (HTTP {status}); boş çizelge olarak gösterilmiyor.",
    en: "Timeline could not be loaded (HTTP {status}); it is not shown as an empty timeline.",
  },
  "advisors.timelineRetry": { tr: "Zaman çizelgesini yeniden dene", en: "Retry timeline" },
  "advisors.sessionRequired": { tr: "Bu sayfa kurumsal oturum gerektirir.", en: "This page requires an enterprise session." },
  "advisors.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "advisors.empty": { tr: "Portal entegrasyonu bağlandığında burada danışman metrikleri görünecek.", en: "Advisor metrics appear here once the portal integration is connected." },
  "advisors.openTimeline": { tr: "Zaman çizelgesi →", en: "Timeline →" },
  "advisors.active": { tr: "Aktif {pct}%", en: "Active {pct}%" },
  "advisors.gap": { tr: "Olay boşluğu {pct}%", en: "Event gap {pct}%" },
  "advisors.unknownNoSession": { tr: "Bilinmeyen süre: bu danışman için oturum verisi yok, ayrım yapılamıyor.", en: "Unknown time: no session data for this advisor, so the split cannot be made." },
  "advisors.unknownOffSession": { tr: "Bilinmeyen süre (oturum dışı): {duration}", en: "Unknown time (off session): {duration}" },
  "advisors.metric.firstResponse": { tr: "İlk müdahale", en: "First response" },
  "advisors.metric.noteAfterCall": { tr: "Not girme süresi", en: "Time to note" },
  "advisors.metric.saleCycle": { tr: "Satış döngüsü", en: "Sales cycle" },
  "advisors.metric.abandoned": { tr: "Yarım bırakılan", en: "Abandoned" },
  "advisors.footer": { tr: "{events} olay · olay boşluğu eşiği {threshold} dk", en: "{events} events · event gap threshold {threshold} min" },
  "advisors.note": { tr: "Bu metrikler iş olayı zaman damgalarından türetilir; portal dışı çalışmayı ölçmez.", en: "These metrics derive from work-event timestamps; they do not measure work outside the portal." },
  "advisors.modalTitle": { tr: "{advisor} — zaman çizelgesi", en: "{advisor} — timeline" },
  "advisors.close": { tr: "kapat ✕", en: "close ✕" },
  "advisors.modalEmpty": { tr: "Bu aralıkta olay bulunamadı.", en: "No events in this range." },
  "advisors.gapLine": { tr: "⋯ {minutes} dk olay boşluğu", en: "⋯ {minutes} min event gap" },
  "advisors.minutes": { tr: "{value} dk", en: "{value} min" },
  "advisors.hoursMinutes": { tr: "{hours} sa {minutes} dk", en: "{hours} h {minutes} min" },
  "aiSafety.alertTitle": {
    tr: "Can güvenliği: önce insanlar",
    en: "Safety first: people before anything else",
  },
  "aiSafety.alertBody": {
    tr: "Herkesi tehlikeden uzaklaştırın ve 112'yi arayın. İşle ilgili kararı ancak herkes güvendeyken verin.",
    en: "Move everyone away from the danger and call 112. Make the business decision only once everyone is safe.",
  },
  "aiSafety.alertBodyMachine": {
    tr: "İnsanları makineden uzaklaştırın; yaralanan varsa 112'yi arayın. İşle ilgili kararı ancak herkes güvendeyken verin.",
    en: "Move people away from the machine; call 112 if anyone is hurt. Make the business decision only once everyone is safe.",
  },
  "aiSafety.alertBodyOther": {
    tr: "İnsanları tehlikeden uzaklaştırın; yaralanan veya rahatsızlanan varsa 112'yi arayın. İşle ilgili kararı ancak herkes güvendeyken verin.",
    en: "Move people away from the danger; call 112 if anyone is hurt or unwell. Make the business decision only once everyone is safe.",
  },
  "aiSafety.hint.other": {
    tr: "Tehlike giderilene kadar oraya kimse girmesin; aracı, cihazı veya ürünü kimse kullanmasın.",
    en: "Until the danger is gone, let no one go in there or use the vehicle, device or product.",
  },
  "aiSafety.stepTitle": {
    tr: "Önce insanları güvene alın",
    en: "Get people to safety first",
  },
  "aiSafety.stepTradeoff": {
    tr: "İş gecikebilir; can güvenliği her zaman önce gelir.",
    en: "Work may be delayed; people's safety always comes first.",
  },
  "aiSafety.caseCategory": { tr: "Can güvenliği", en: "People's safety" },
  "aiSafety.caseImpact": {
    tr: "İnsanlar zarar görebilir. İş etkisine herkes güvende olunca bakın.",
    en: "People may get hurt. Look at the business impact once everyone is safe.",
  },
  "aiSafety.caseConfidence": {
    tr: "Can güvenliği uyarılarında güven puanı hesaplanmaz; bu sabit bir değerdir.",
    en: "No confidence score is calculated for safety alerts; this is a fixed value.",
  },
  "aiSafety.caseSource": { tr: "Yazdığınız not", en: "Your note" },
  "aiSafety.stepAfter": {
    tr: "Yapay zekâ can güvenliğinde seçenek önermez. Herkes güvende olunca iş tarafı için yeni bir analiz çalıştırın.",
    en: "AI does not suggest options when safety is at risk. Once everyone is safe, run a new analysis for the business side.",
  },
  "aiSafety.hint.fire": {
    tr: "Dumanı veya alevi olan malzemeyi taşımayın, taşıtmayın.",
    en: "Do not move anything that is smoking or burning.",
  },
  "aiSafety.hint.chemical": {
    tr: "Gazın, dumanın veya sızıntının olduğu yere kimseyi göndermeyin; havalandırmayı açmak için bile.",
    en: "Do not send anyone into the gas, fumes or spill, not even to switch on ventilation.",
  },
  "aiSafety.hint.injury": {
    tr: "112'nin söylediklerini uygulayın. Zehirlenme varsa ürünün kutusunu sağlık ekibine gösterin.",
    en: "Follow the instructions given by 112. If someone was poisoned, show the product container to the medical team.",
  },
  "aiSafety.hint.electric": {
    tr: "Kopan tele, suya değen panoya veya çarpılan kişiye elektrik kesilmeden dokunmayın.",
    en: "Do not touch a fallen wire, a wet panel or a person who was shocked until the power is off.",
  },
  "aiSafety.hint.structure": {
    tr: "Alanın girişini kapatın; altına veya içine kimse girmesin.",
    en: "Close off the area; let no one go under or inside it.",
  },
  "aiSafety.hint.machine": {
    tr: "Makineyi veya aracı durdurun, enerjisini kesin; koruması onarılmadan çalıştırmayın.",
    en: "Stop the machine or vehicle and cut its power; do not run it until the protection is repaired.",
  },
  "aiSafety.hint.patient": {
    tr: "Hastane acil ekibini hemen çağırın ve yedek cihaz planını uygulayın; teknisyeni beklemeyin.",
    en: "Call the hospital emergency team now and use the backup equipment plan; do not wait for the technician.",
  },
  "aiSafety.hint.threat": {
    tr: "Karşı koymayın, bulunduğunuz yeri polise bildirin.",
    en: "Do not resist; tell the police where you are.",
  },
  "aiSafety.defect": {
    tr: "Kusurlu olanı onarılana kadar kimseye kullandırmayın. Yaralanan olursa 112'yi arayın.",
    en: "Let no one use the faulty item until it is repaired. Call 112 if anyone is hurt.",
  },
  "aiSafety.note": {
    tr: "Yapay zekâ yanılabilir ve acil durumu fark etmeyebilir. Can güvenliği söz konusuysa önce insanları uzaklaştırın ve 112'yi arayın.",
    en: "AI can be wrong and may not notice an emergency. If anyone's safety is at risk, move people away first and call 112.",
  },
  "aiSafety.checkNumbers": {
    tr: "Karar vermeden önce rakamları ve hesapları kontrol edin.",
    en: "Check the figures and calculations before you decide.",
  },
  "aiSafety.missingNumbers": {
    tr: "Kaynak metinde bulunmayan sayılar: {numbers}",
    en: "Numbers not found in the source text: {numbers}",
  },
  "calc.title": {
    tr: "ABYS hesabı",
    en: "ABYS calculation",
  },
  "calc.note": {
    tr: "Yalnızca metninizdeki sayılarla hesaplandı. Metinde geçmeyen gelir, gider ve stok hareketleri dahil değildir.",
    en: "Calculated only from the numbers in your text. Income, costs and stock movements not mentioned there are not included.",
  },
  "calc.modelTitle": { tr: "Kararla ilgili hesaplar", en: "Calculations for this decision" },
  "calc.modelNote": {
    tr: "İşlemi yapay zekâ kurdu, sonucu ABYS hesapladı. Karar vermeden önce işlemin durumunuza uyduğuna bakın.",
    en: "The AI set up the calculation and ABYS worked out the result. Check that it fits your situation before you decide.",
  },
  "calc.unused": { tr: "Bu hesaplara girmeyen tutar: {amounts}", en: "Amount not used in these calculations: {amounts}" },
  "calc.stockCover": {
    tr: "Stok yaklaşık {days} gün yeter ({stock} ÷ {daily}).",
    en: "Stock lasts about {days} days ({stock} ÷ {daily}).",
  },
  "calc.stockGap": {
    tr: "Stok {days} gün yeter, bugün verilen sipariş ise {lead} gün sonra gelir: arada yaklaşık {gap} gün stoksuz kalınır ve {units} birimlik ihtiyaç karşılanamaz ({lead} × {daily} − {stock}).",
    en: "Stock lasts {days} days, but an order placed today arrives in {lead} days: about {gap} days without stock, and {units} units of demand cannot be met ({lead} × {daily} − {stock}).",
  },
  "calc.stockSlack": {
    tr: "Tedarik {lead} gün sürüyor. Stok bitmeden yetişmesi için sipariş en geç {slack} gün içinde verilmeli.",
    en: "Supply takes {lead} days. To arrive before stock runs out, order within {slack} days at the latest.",
  },
  "calc.minOrderCost": {
    tr: "En az siparişin tutarı {total} TL ({qty} × {cost} TL).",
    en: "The minimum order costs TRY {total} ({qty} × TRY {cost}).",
  },
  "calc.minOrderDays": {
    tr: "En az sipariş yaklaşık {days} günlük satışa denk ({qty} ÷ {daily}).",
    en: "The minimum order equals about {days} days of sales ({qty} ÷ {daily}).",
  },
  "calc.priceUp": {
    tr: "Fiyat artışının aylık tutarı {total} TL (({to} − {from}) × {volume}).",
    en: "The price increase amounts to TRY {total} per month (({to} − {from}) × {volume}).",
  },
  "calc.priceDown": {
    tr: "Fiyat düşüşünün aylık tutarı {total} TL (({from} − {to}) × {volume}).",
    en: "The price decrease amounts to TRY {total} per month (({from} − {to}) × {volume}).",
  },
  "calc.offerSaves": {
    tr: "{offer} TL'lik teklif, {to} TL'ye göre ayda {total} TL daha ucuz.",
    en: "The TRY {offer} offer is TRY {total} cheaper per month than TRY {to}.",
  },
  "calc.offerAboveNew": {
    tr: "{offer} TL'lik teklif, {to} TL'ye göre ayda {total} TL daha pahalı.",
    en: "The TRY {offer} offer is TRY {total} more expensive per month than TRY {to}.",
  },
  "calc.offerAboveOld": {
    tr: "{offer} TL'lik teklif, eski fiyat {from} TL'ye göre hâlâ ayda {total} TL daha pahalı.",
    en: "The TRY {offer} offer is still TRY {total} more expensive per month than the old price of TRY {from}.",
  },
  "calc.scrapUp": {
    tr: "Fire artışı ayda {units} birim ek kayıp ({production} × (%{to} − %{from})).",
    en: "The scrap increase means {units} more units lost per month ({production} × ({to}% − {from}%)).",
  },
  "calc.scrapDown": {
    tr: "Fire düşüşü ayda {units} birim daha az kayıp ({production} × (%{from} − %{to})).",
    en: "The scrap decrease means {units} fewer units lost per month ({production} × ({from}% − {to}%)).",
  },
  "calc.scrapCostUp": {
    tr: "Bu ek kaybın maliyeti ayda {total} TL ({units} × {cost} TL).",
    en: "This extra loss costs TRY {total} per month ({units} × TRY {cost}).",
  },
  "calc.scrapCostDown": {
    tr: "Bu azalmanın karşılığı ayda {total} TL ({units} × {cost} TL).",
    en: "This reduction is worth TRY {total} per month ({units} × TRY {cost}).",
  },
  "calc.discount": {
    tr: "%{pct} indirimle {amount} TL yerine {net} TL olur; indirimin tutarı {cut} TL.",
    en: "With a {pct}% discount, TRY {amount} becomes TRY {net}; the discount is TRY {cut}.",
  },
  "calc.cashGap": {
    tr: "Mevcut {cash} TL, {due} TL ödeme için {left} TL eksik.",
    en: "The available TRY {cash} is TRY {left} short of the TRY {due} payment.",
  },
  "calc.cashLeft": {
    tr: "Mevcut {cash} TL ile {due} TL ödenince {left} TL kalır.",
    en: "After paying TRY {due} from the available TRY {cash}, TRY {left} remains.",
  },
  "calc.cashAfterGap": {
    tr: "İndirimli tahsilatla para {total} TL olur ({cash} + {net}); {due} TL ödeme için hâlâ {left} TL eksik.",
    en: "With the discounted collection, cash becomes TRY {total} ({cash} + {net}); still TRY {left} short of the TRY {due} payment.",
  },
  "calc.cashExpectedGap": {
    tr: "Beklenen {expected} TL zamanında gelirse para {total} TL olur ({cash} + {expected}); {due} TL ödeme için {left} TL eksik.",
    en: "If the expected TRY {expected} arrives in time, cash becomes TRY {total} ({cash} + {expected}); TRY {left} short of the TRY {due} payment.",
  },
  "calc.cashExpectedLeft": {
    tr: "Beklenen {expected} TL zamanında gelirse para {total} TL olur ({cash} + {expected}); {due} TL ödenince {left} TL kalır.",
    en: "If the expected TRY {expected} arrives in time, cash becomes TRY {total} ({cash} + {expected}); TRY {left} remains after paying TRY {due}.",
  },
  "calc.cashExpectedLate": {
    tr: "Beklenen {expected} TL ödemeden sonra gelirse {due} TL ödeme günü {left} TL eksik kalır (elde {cash} TL).",
    en: "If the expected TRY {expected} arrives after the payment, you are TRY {left} short on the day TRY {due} is due (TRY {cash} in hand).",
  },
  "calc.cashAfterLeft": {
    tr: "İndirimli tahsilatla para {total} TL olur ({cash} + {net}); {due} TL ödenince {left} TL kalır.",
    en: "With the discounted collection, cash becomes TRY {total} ({cash} + {net}); TRY {left} remains after paying TRY {due}.",
  },
  "analysis.noProfile": { tr: "Bu oturum için kurum profili bulunamadı.", en: "No organization profile was found for this session." },
  "analysis.calc.fieldRequired": {
    tr: "Gerekli alan: kurum verisini veya kendi değerinizi girin; varsayılan kullanılmaz.",
    en: "Required field: enter organisation data or your own value; no default is used.",
  },
  "analysis.calc.fieldPositive": { tr: "0'dan büyük bir sayı girin.", en: "Enter a number greater than 0." },
  "analysis.calc.fieldNonNegative": { tr: "Negatif olmayan bir sayı girin.", en: "Enter a number that is not negative." },
  "analysis.calc.noResult": {
    tr: "Girilen değerler tutarsız (ör. parça bütünü aşıyor); sonuç üretilmedi.",
    en: "The values entered are inconsistent (e.g. a part exceeds the whole); no result was produced.",
  },
  "analysis.subtitle": { tr: "AI destekli senaryo analizi yapın ya da manuel hesaplayıcıları kullanın.", en: "Run an AI-assisted scenario analysis or use the manual calculators." },
  "analysis.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "analysis.unknownError": { tr: "Bilinmeyen hata.", en: "Unknown error." },
  "analysis.analyzing": { tr: "Analiz ediliyor…", en: "Analyzing…" },
  "analysis.analyze": { tr: "Analiz et →", en: "Analyze →" },
  "analysis.saveReport": { tr: "Rapor olarak kaydet", en: "Save as report" },
  "analysis.savedReport": { tr: "Rapor olarak kaydedildi ✓", en: "Saved as report ✓" },
  "analysis.saveReportFailed": { tr: "Rapor kaydedilemedi (yetki veya bağlantı sorunu).", en: "Could not save the report (permission or connection problem)." },
  "analysis.result.status": { tr: "Durum", en: "Status" },
  "analysis.result.problem": { tr: "Sorun", en: "Problem" },
  "analysis.result.action": { tr: "Aksiyon", en: "Action" },
  "analysis.tab.ai": { tr: "AI Analiz", en: "AI Analysis" },
  "analysis.tab.calculator": { tr: "Hesaplayıcı", en: "Calculator" },
  "analysis.calculator.intro": { tr: "{sector} için hazırlanmış hesaplayıcılar.", en: "Calculators prepared for {sector}." },
  "analysis.byCategoryHeading": { tr: "Hizmet türüne göre görev", en: "Tasks by service type" },
  "analysis.colService": { tr: "Hizmet", en: "Service" },
  "analysis.colTotal": { tr: "Toplam", en: "Total" },
  "analysis.colOpen": { tr: "Açık", en: "Open" },
  "analysis.colOverdue": { tr: "Geciken", en: "Overdue" },
  "analysis.byTeamHeading": { tr: "Ekibe göre iş yükü", en: "Workload by team" },
  "analysis.colTeam": { tr: "Ekip", en: "Team" },
  "analysis.colOpenTask": { tr: "Açık görev", en: "Open tasks" },
  "analysis.colCapacity": { tr: "Kapasite", en: "Capacity" },
  "analysis.colUtilization": { tr: "Kullanım", en: "Utilization" },
  "analysis.byLocationHeading": { tr: "Lokasyona göre açık iş", en: "Open work by location" },
  "analysis.noOpenWork": { tr: "Açık iş bulunmuyor.", en: "No open work." },
  "analysis.kpi.opsHealth": { tr: "Operasyon Sağlığı", en: "Operations health" },
  "analysis.kpi.sla": { tr: "SLA Uyum Oranı", en: "SLA compliance" },
  "analysis.kpi.teamCapacity": { tr: "Ekip Kapasite Skoru", en: "Team capacity score" },
  "analysis.kpi.customerRisk": { tr: "Müşteri Risk Skoru", en: "Customer risk score" },
  "analysis.kpi.openDeals": { tr: "Açık Satış Fırsatı", en: "Open deals" },
  "analysis.kpi.upcomingRenewal": { tr: "Yaklaşan Yenileme", en: "Upcoming renewals" },
  "memory.subtitle": { tr: "ABYS her öneriyi, her kararı ve her sonucu kaydeder. Sistemi değiştirmek bir yazılımı değiştirmek değil, kurumun karar hafızasını kaybetmek anlamına gelir — bu sayfa o hafızadır.", en: "ABYS records every recommendation, every decision and every outcome. Changing the system is not swapping software; it is losing the institution's decision memory — this page is that memory." },
  "memory.statTotal": { tr: "Toplam karar", en: "Total decisions" },
  "memory.statAcceptance": { tr: "Öneri kabul oranı", en: "Recommendation acceptance" },
  "memory.statOutcome": { tr: "Sonucu kaydedilen", en: "Outcomes recorded" },
  "memory.statSuccess": { tr: "İyileşme oranı", en: "Improvement rate" },
  "memory.tabDecisions": { tr: "Karar hafızası ({count})", en: "Decision memory ({count})" },
  "memory.tabAudit": { tr: "Denetim günlüğü ({count})", en: "Audit log ({count})" },
  "memory.tabDocuments": { tr: "Belgeler", en: "Documents" },
  "memory.emptyDecisions": { tr: "Henüz karar kaydı yok. Karar Merkezi'nde bir vakayı karara bağladığınızda burada görünür.", en: "No decision records yet. Once you decide a case in the Decision Center it appears here." },
  "memory.emptyAudit": { tr: "Henüz denetim kaydı yok.", en: "No audit records yet." },
  "memory.actor": { tr: "Aktör: {actor}", en: "Actor: {actor}" },
  "memory.docs.heading": { tr: "Belge ekle", en: "Add document" },
  "memory.docs.intro": { tr: "Prosedür, politika, olay raporu veya toplantı kararı ekleyin. Belge parçalara bölünür ve Ask ABYS cevaplarında atıfla kullanılır. İçerik talimat olarak değil, yalnızca veri olarak işlenir.", en: "Add a procedure, policy, incident report or meeting decision. The document is split into chunks and cited in Ask ABYS answers. Content is treated as data, never as instructions." },
  "memory.docs.titlePlaceholder": { tr: "Belge başlığı", en: "Document title" },
  "memory.docs.typeTitle": { tr: "Belge türü", en: "Document type" },
  "memory.docs.roleHint": {
    tr: "Rol kısıtı — boş bırakılırsa tüm roller erişebilir",
    en: "Role restriction — leave empty to allow all roles",
  },
  "memory.docs.roleAny": { tr: "Tüm roller erişebilir", en: "All roles can access" },
  "memory.docs.roleCeo": { tr: "Yalnızca CEO", en: "CEO only" },
  "memory.docs.roleSysAdmin": { tr: "Yalnızca sistem yöneticisi", en: "System administrator only" },
  "memory.docs.roleAuditor": { tr: "Yalnızca denetçi", en: "Auditor only" },
  "memory.docs.textPlaceholder": { tr: "Belge metnini yapıştırın ya da yukarıdan dosya seçin…", en: "Paste the document text or choose a file above…" },
  "memory.docs.adding": { tr: "Ekleniyor…", en: "Adding…" },
  "memory.docs.add": { tr: "Belgeyi kurumsal hafızaya ekle", en: "Add document to institutional memory" },
  "memory.docs.fileHeading": { tr: "Dosyadan belge ekle (PDF / DOCX)", en: "Add document from file (PDF / DOCX)" },
  "memory.docs.fileIntro": { tr: "PDF veya Word (.docx) dosyasından metin otomatik çıkarılır. Diğer türler için yukarıdaki yapıştırma yolunu kullanın.", en: "Text is extracted automatically from PDF or Word (.docx) files. For other types use the paste path above." },
  "memory.docs.fileTitlePlaceholder": { tr: "Belge başlığı (boşsa dosya adı kullanılır)", en: "Document title (file name used if empty)" },
  "memory.docs.uploading": { tr: "Yükleniyor…", en: "Uploading…" },
  "memory.docs.addFile": { tr: "Dosyayı kurumsal hafızaya ekle", en: "Add file to institutional memory" },
  "memory.docs.listHeading": { tr: "Kurumsal belgeler", en: "Institutional documents" },
  "memory.docs.listHeadingCount": { tr: "Kurumsal belgeler ({count})", en: "Institutional documents ({count})" },
  "memory.docs.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "memory.docs.empty": { tr: "Henüz belge yok. Yukarıdan ekleyin.", en: "No documents yet. Add one above." },
  "memory.docs.chunkInfo": { tr: "{chunks} parça · {kb} KB · {by}", en: "{chunks} chunks · {kb} KB · {by}" },
  "memory.docs.docsFailed": { tr: "Belgeler yüklenemedi.", en: "Documents could not be loaded." },
  "memory.docs.sessionRequired": { tr: "Belgeler kurumsal oturum gerektirir.", en: "Documents require an organization session." },
  "memory.docs.uploadFailed": { tr: "Dosya yüklenemedi.", en: "File could not be uploaded." },
  "memory.docs.addFailed": { tr: "Belge eklenemedi.", en: "Document could not be added." },
  "memory.docs.added": { tr: "Belge eklendi — {chunks} parçaya bölündü ve Ask ABYS'te aranabilir.", en: "Document added — split into {chunks} chunks and searchable in Ask ABYS." },
  "memory.row.confidence": { tr: "Güven %{value}", en: "Confidence {value}%" },
  "memory.row.recommendation": { tr: "ABYS önerisi:", en: "ABYS recommendation:" },
  "memory.row.applied": { tr: "· Uygulanan: {action}", en: "· Applied: {action}" },
  "memory.row.reason": { tr: "Gerekçe: {reason}", en: "Rationale: {reason}" },
  "memory.row.outcomeHeading": { tr: "Sonuç:", en: "Outcome:" },
  "memory.row.notePlaceholder": { tr: "Ne oldu? (örn: rötar 12 dk ile sınırlı kaldı)", en: "What happened? (e.g. delay stayed within 12 min)" },
  "memory.row.save": { tr: "Kaydet", en: "Save" },
  "memory.row.cancel": { tr: "Vazgeç", en: "Cancel" },
  "memory.row.record": { tr: "+ Sonucu kaydet — ABYS bundan öğrenir", en: "+ Record outcome — ABYS learns from it" },
  "memory.outcome.improved": { tr: "iyileşme sağlandı", en: "improved" },
  "memory.outcome.unchanged": { tr: "değişim olmadı", en: "unchanged" },
  "memory.outcome.worsened": { tr: "durum kötüleşti", en: "worsened" },
  "memory.choice.accepted": { tr: "Kabul edildi", en: "Accepted" },
  "memory.choice.rejected": { tr: "Reddedildi", en: "Rejected" },
  "memory.choice.modified": { tr: "Değiştirilerek uygulandı", en: "Applied with changes" },
  "memory.auditType.analysis_run": { tr: "Analiz çalıştırıldı", en: "Analysis run" },
  "memory.auditType.case_generated": { tr: "Vaka üretildi", en: "Case generated" },
  "memory.auditType.decision_made": { tr: "Karar verildi", en: "Decision made" },
  "memory.auditType.outcome_recorded": { tr: "Sonuç kaydedildi", en: "Outcome recorded" },
  "memory.auditType.data_ingested": { tr: "Veri alındı", en: "Data ingested" },
  "scenarios.subtitle": {
    tr: "Değişkenleri değiştirin, taban/iyimser/kötümser karşılaştırın. Tüm sayılar deterministik formüllerle hesaplanır — model sayı üretmez; formül, sınırlar ve duyarlılık her sonuçla birlikte gösterilir.",
    en: "Change the variables and compare base/optimistic/pessimistic cases. Every number comes from deterministic formulas — the model invents no values; the formula, limits and sensitivity are shown with each result.",
  },
  "scenarios.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "scenarios.runFailed": { tr: "Senaryo çalıştırılamadı.", en: "Scenario could not run." },
  "scenarios.unauthorized": {
    tr: "Senaryo Laboratuvarı kurumsal oturum gerektirir.",
    en: "Scenario Lab requires an enterprise session.",
  },
  "scenarios.templatesFailed": { tr: "Şablonlar yüklenemedi.", en: "Templates could not be loaded." },
  "scenarios.defaultName": { tr: "Senaryo", en: "Scenario" },
  "scenarios.twinNeedCurrency": {
    tr: "Dijital ikiz karşılaştırması için senaryo toplamı TRY, EUR, USD veya GBP cinsinden olmalı.",
    en: "For a digital twin comparison the scenario total must be in TRY, EUR, USD or GBP.",
  },
  "scenarios.twinRiskTitle": { tr: "{name} etkisi", en: "{name} impact" },
  "scenarios.twinRiskEvidence": {
    tr: "Senaryo toplamı {value} {unit}; nakit etkisi senaryo varsayımı olarak uygulandı.",
    en: "Scenario total {value} {unit}; cash impact applied as a scenario assumption.",
  },
  "scenarios.twinFailedHttp": { tr: "Karşılaştırma başarısız (HTTP {status}).", en: "Comparison failed (HTTP {status})." },
  "scenarios.twinFailed": { tr: "Dijital ikiz karşılaştırması başarısız.", en: "Digital twin comparison failed." },
  "scenarios.namePlaceholder": { tr: "Senaryo adı", en: "Scenario name" },
  "scenarios.calculating": { tr: "Hesaplanıyor…", en: "Calculating…" },
  "scenarios.compare": { tr: "Karşılaştır", en: "Compare" },
  "scenarios.calculateAndSave": { tr: "Hesapla ve kaydet", en: "Calculate and save" },
  "scenarios.formula": { tr: "Formül: {formula}", en: "Formula: {formula}" },
  "scenarios.twinHeading": { tr: "Senaryo → Dijital ikiz", en: "Scenario → Digital twin" },
  "scenarios.twinDescription": {
    tr: "Senaryo toplamı, açık bir nakit etkisi varsayımı olarak mevcut kurumsal durumla karşılaştırılır. Para birimleri toplanmaz.",
    en: "The scenario total is compared with the current enterprise state as an explicit cash-impact assumption. Currencies are never summed.",
  },
  "scenarios.twinBusy": { tr: "Karşılaştırılıyor…", en: "Comparing…" },
  "scenarios.twinCompare": { tr: "Dijital ikizle karşılaştır", en: "Compare with digital twin" },
  "scenarios.twinBalance": { tr: "{currency} nakit dengesi", en: "{currency} cash balance" },
  "scenarios.twinDelta": { tr: "Fark: {value} {currency}", en: "Delta: {value} {currency}" },
  "scenarios.twinSummary": {
    tr: "{deltas} açık delta · {risks} senaryo riski · {currencies}",
    en: "{deltas} open deltas · {risks} scenario risks · {currencies}",
  },
  "scenarios.twinCurrencyNew": { tr: "Yeni para birimi: {list}", en: "New currency: {list}" },
  "scenarios.twinCurrencyExisting": { tr: "Mevcut para birimleri", en: "Existing currencies" },
  "scenarios.sensitivityHeading": { tr: "Duyarlılık", en: "Sensitivity" },
  "scenarios.invalidData": {
    tr: "Yetersiz veri: {fields}. Sonuç, simülasyon veya kayıt üretilmedi.",
    en: "Insufficient data: {fields}. No result, simulation or record was produced.",
  },
  "scenarios.reason.zero_denominator": { tr: "0'dan büyük olmalı", en: "must be greater than 0" },
  "scenarios.reason.inconsistent": { tr: "değerler birbiriyle tutarlı değil", en: "values are inconsistent with each other" },
  "scenarios.insufficientData": {
    tr: "Yetersiz veri: {fields} için ölçülen KPI veya kendi değerinizi girin. Sonuç uydurulmadı.",
    en: "Insufficient data: enter a measured KPI or your own value for {fields}. No result was invented.",
  },
  "scenarios.requiresData": {
    tr: "Kurum verisi gerekli: ölçülen KPI'yı kullanın veya kendi değerinizi girin. Varsayılan değer kullanılmaz.",
    en: "Organisation data required: use the measured KPI or enter your own value. No default is used.",
  },
  "kpiDenominator.issue.missing": {
    tr: "Kurum yapılandırması yok; KPI hesaplanmaz.",
    en: "No organisation configuration; the KPI is not calculated.",
  },
  "kpiDenominator.issue.invalid_schema": {
    tr: "Yapılandırma şemaya uymuyor.",
    en: "The configuration does not match the schema.",
  },
  "kpiDenominator.issue.not_configurable": {
    tr: "Bu KPI kesit payda yapılandırması almaz.",
    en: "This KPI does not take a stock denominator configuration.",
  },
  "kpiDenominator.issue.unknown_kpi": {
    tr: "Bu KPI kesit payda yapılandırması almaz.",
    en: "This KPI does not take a stock denominator configuration.",
  },
  "kpiDenominator.issue.profile_mismatch": {
    tr: "KPI, kurumun onaylı sektör paketine ait değil.",
    en: "The KPI does not belong to the organisation's confirmed sector pack.",
  },
  "kpiDenominator.issue.org_mismatch": {
    tr: "Yapılandırma başka bir kuruma ait.",
    en: "The configuration belongs to another organisation.",
  },
  "kpiDenominator.issue.definition_missing": {
    tr: "KPI tanımı yok veya formülsüz; önce tanım oluşturulmalı.",
    en: "The KPI definition is missing or has no formula; create the definition first.",
  },
  "kpiDenominator.issue.definition_stale": {
    tr: "KPI tanımı değişti; yapılandırma yeniden onaylanmalı.",
    en: "The KPI definition changed; the configuration must be approved again.",
  },
  "kpiDenominator.issue.unit_mismatch": {
    tr: "Kesit birimi KPI formülündeki birimle uyuşmuyor.",
    en: "The stock unit does not match the unit in the KPI formula.",
  },
  "kpiDenominator.issue.period_mismatch": {
    tr: "Yapılandırma dönemi toplulaştırma dönemiyle uyuşmuyor.",
    en: "The configuration period does not match the aggregation period.",
  },
  "kpiDenominator.issue.averaging_mismatch": {
    tr: "Dönem sonu kesitinde ortalama seçilmez; dönem ortalamasında ortalama türü zorunlu.",
    en: "A period-end snapshot takes no averaging; a period average requires an averaging type.",
  },
  "kpiDenominator.issue.weight_field_required": {
    tr: "Ağırlıklı ortalama için ağırlık alanı zorunlu.",
    en: "A weighted average requires a weight field.",
  },
  "kpiDenominator.issue.weight_field_forbidden": {
    tr: "Ağırlık alanı yalnızca ağırlıklı ortalamada kullanılır.",
    en: "A weight field is only used with a weighted average.",
  },
  "kpiDenominator.issue.field_conflict": {
    tr: "Ağırlık/kapsam alanı KPI alanlarından farklı olmalı.",
    en: "The weight/scope field must differ from the KPI fields.",
  },
  "kpiDenominator.heading": { tr: "Kesit paydalı KPI yapılandırması", en: "Stock-denominator KPI configuration" },
  "kpiDenominator.help": { tr: "Bu KPI'larda payda bir kesittir (ör. hayvan, abone, açık talep sayısı); kayıtları toplamak çift sayar. Kesitin nasıl okunacağını kurumunuz belirler. Yapılandırma yoksa KPI hesaplanmaz; varsayılan kullanılmaz.", en: "These KPIs have a stock denominator (e.g. animals, customers, open tickets); summing records double counts. Your organisation decides how the stock is read. Without a configuration the KPI is not calculated; no default is used." },
  "kpiDenominator.active": { tr: "Etkin", en: "Active" },
  "kpiDenominator.fields": { tr: "Pay (akış): {flow} · Payda (kesit): {stock} — {meaning}, formül birimi: {unit}", en: "Numerator (flow): {flow} · Denominator (stock): {stock} — {meaning}, formula unit: {unit}" },
  "kpiDenominator.modeLabel": { tr: "Payda okuma biçimi", en: "Denominator reading" },
  "kpiDenominator.mode.period_end_snapshot": { tr: "Dönem sonu kesiti", en: "Period-end snapshot" },
  "kpiDenominator.mode.period_average": { tr: "Dönem ortalaması", en: "Period average" },
  "kpiDenominator.averagingLabel": { tr: "Ortalama türü", en: "Averaging type" },
  "kpiDenominator.averaging.arithmetic": { tr: "Aritmetik ortalama", en: "Arithmetic mean" },
  "kpiDenominator.averaging.weighted": { tr: "Ağırlıklı ortalama", en: "Weighted mean" },
  "kpiDenominator.weightLabel": { tr: "Ağırlık alanı (ör. kapsanan gün)", en: "Weight field (e.g. covered days)" },
  "kpiDenominator.scopeLabel": { tr: "Kapsam alanı (isteğe bağlı, ör. birim)", en: "Scope field (optional, e.g. unit)" },
  "kpiDenominator.scope": { tr: "Kapsam", en: "Scope" },
  "kpiDenominator.unitLabel": { tr: "Kesit birimi", en: "Stock unit" },
  "kpiDenominator.rationaleLabel": { tr: "Gerekçe (kurum tanımı)", en: "Rationale (organisation definition)" },
  "kpiDenominator.approve": { tr: "Onayla", en: "Approve" },
  "kpiDenominator.revoke": { tr: "Geri çek", en: "Revoke" },
  "kpiDenominator.formIncomplete": { tr: "Okuma biçimi, birim ve gerekçe zorunlu; dönem sonu kesitinde 1–31 gün tolerans, ortalamada tür, ağırlıklı ortalamada ağırlık alanı gerekir.", en: "Reading, unit and rationale are required; a period-end snapshot needs a 1–31 day tolerance, an average needs a type and a weighted average needs a weight field." },
  "kpiAgg.reason.conflicting_snapshot": { tr: "Aynı kapsam ve zamanda çelişen kesit değerleri", en: "Conflicting stock values for the same scope and time" },
  "kpiDenominator.issue.snapshot_max_age_required": { tr: "Dönem sonu kesitinde kesit tazelik toleransı (gün) zorunlu.", en: "A period-end snapshot requires a snapshot age tolerance (days)." },
  "kpiDenominator.issue.snapshot_max_age_forbidden": { tr: "Kesit tazelik toleransı yalnızca dönem sonu kesitinde kullanılır.", en: "A snapshot age tolerance is only used with a period-end snapshot." },
  "kpiDenominator.maxAgeLabel": { tr: "Kesit tazelik toleransı (gün, 1–31)", en: "Snapshot age tolerance (days, 1–31)" },
  "kpiDenominator.maxAge": { tr: "Tolerans", en: "Tolerance" },
  "kpiDenominator.days": { tr: "gün", en: "days" },
  "kpiDenominator.granularity": { tr: "Dönem", en: "Period" },
  "kpiDenominator.granularity.month": { tr: "ay", en: "month" },
  "kpiDenominator.granularity.day": { tr: "gün", en: "day" },
  "kpiDenominator.approvedAt": { tr: "Onay", en: "Approved" },
  "kpiDenominator.rationale": { tr: "Gerekçe", en: "Rationale" },
  "kpiDenominator.averageNote": { tr: "Dönem ortalaması yalnızca dönemde kaynaktan gelen kesit gözlemlerinin (aritmetik veya seçilen alanla ağırlıklı) ortalamasıdır; eksik günler doldurulmaz ve tam dönem örneklemesi garanti edilmez. Dönem sonu kesitinde, kapsamın son gözlemi dönem sonuna seçtiğiniz toleranstan uzaksa dönem hesaplanmaz.", en: "A period average is only the (arithmetic or chosen-field weighted) average of the stock observations the source delivered in the period; missing days are not filled and full-period sampling is not guaranteed. For a period-end snapshot, if a scope's last observation is further from period end than your tolerance, the period is not calculated." },
  "kpiAgg.reason.stale_snapshot": { tr: "Kesit dönem sonuna göre bayat (tolerans aşıldı)", en: "Snapshot too old relative to period end (tolerance exceeded)" },
  "kpiDenominator.issue.mode_mismatch": { tr: "Bu KPI'nın formülü bu payda okuma biçimine izin vermiyor.", en: "This KPI's formula does not allow this denominator reading." },
  "kpiDenominator.currencyNote": { tr: "Parasal KPI (pay ve/veya payda parasal): her kayıt currency alanı taşımalı; para birimi tahmin edilmez, dönemde tek para birimi zorunlu.", en: "Monetary KPI (numerator and/or denominator is monetary): every record must carry a currency field; currency is never inferred and a single currency per period is required." },
  "kpiDenominator.invalidBody": { tr: "Geçersiz istek gövdesi.", en: "Invalid request body." },
  "kpiDenominator.invalidAction": { tr: "Geçersiz işlem.", en: "Invalid action." },
  "scenarios.bindingMismatch": {
    tr: "Ölçümler aynı raporlama dönemine veya aynı kayıt kapsamına ait değil; birlikte otomatik kullanılmadı.",
    en: "The measurements do not belong to the same reporting period or record scope; they were not used together automatically.",
  },
  "scenarios.bindingAmbiguous": {
    tr: "Bazı KPI'lar birden fazla veri kaynağında veya kapsamda bulundu; hangisinin kullanılacağı belirsiz olduğu için otomatik bağlanmadı.",
    en: "Some KPIs exist in more than one data source or scope; they were not linked automatically because the right one is ambiguous.",
  },
  "scenarios.useMeasured": {
    tr: "Ölçülen KPI değerlerini kullan (yalnızca birebir eşleşenler)",
    en: "Use measured KPI values (exact matches only)",
  },
  "scenarios.measuredBinding": {
    tr: "Ölçülen KPI: {label} = {value}",
    en: "Measured KPI: {label} = {value}",
  },
  "scenarios.inputOrigins": {
    tr: "Girdi kaynakları: {measured} ölçülen KPI, {defaults} varsayılan/kullanıcı girdisi.",
    en: "Input sources: {measured} measured KPIs, {defaults} defaults/user inputs.",
  },
  "scenarios.provenanceHeading": { tr: "Hesap kaynağı", en: "Calculation source" },
  "scenarios.engine": { tr: "Motor: {engine}", en: "Engine: {engine}" },
  "scenarios.calculatedAt": { tr: "Hesaplandı: {at}", en: "Calculated: {at}" },
  "scenarios.limitsHeading": { tr: "Sınırlar", en: "Limits" },
  "scenarios.saved": { tr: "Senaryo kaydedildi (kurumsal hafızada).", en: "Scenario saved (institutional memory)." },
  "scenarios.sim.heading": { tr: "Belirsizlik aralığı — Monte Carlo", en: "Uncertainty range — Monte Carlo" },
  "scenarios.sim.p10": { tr: "P10 (iyi)", en: "P10 (good)" },
  "scenarios.sim.p50": { tr: "P50 (beklenen)", en: "P50 (expected)" },
  "scenarios.sim.p90": { tr: "P90 (kötü)", en: "P90 (bad)" },
  "scenarios.sim.summary": {
    tr: "{label}: taban {base} {unit} · ortalama {mean} · std. sapma {stdDev}",
    en: "{label}: base {base} {unit} · mean {mean} · std. dev. {stdDev}",
  },
  "scenarios.sim.probability": {
    tr: "Tabanı aşma olasılığı %{above} · tabanın %20 üzerini aşma olasılığı %{above20} · {samples} örnek, tohum {seed}",
    en: "Probability of exceeding base {above}% · of exceeding base by 20% {above20}% · {samples} samples, seed {seed}",
  },
  "scenarios.sim.assumptionsHeading": { tr: "Varsayımlar", en: "Assumptions" },
  "scenarios.sim.assumptionLine": {
    tr: "{label}: alt {low} · mod {mode} · üst {high} {unit}",
    en: "{label}: low {low} · mode {mode} · high {high} {unit}",
  },
  "scenarios.sim.engineNote": { tr: "Motor: {engine}. {note}", en: "Engine: {engine}. {note}" },
  "kpi.subtitle": { tr: "Tahmin ve erken uyarı, kurumun gerçek zaman serisinden beslenir. Metriği tanımlayın, geçmiş değerleri tek tek veya toplu yapıştırarak ekleyin. Buradaki her nokta denetim kaydına ve veri soyuna bağlanır.", en: "Forecasting and early warning are fed by the institution's real time series. Define the metric, then add historical values one by one or by pasting a batch. Every point here is tied to the audit trail and data lineage." },
  "kpi.loadFailed": { tr: "KPI verisi yüklenemedi.", en: "KPI data could not be loaded." },
  "kpi.retry": { tr: "Yeniden dene", en: "Try again" },
  "kpi.needMetricAndValue": { tr: "Metrik adı ve en az bir değer gerekir.", en: "A metric name and at least one value are required." },
  "kpi.saveFailedHttp": { tr: "Kaydetme başarısız (HTTP {status}).", en: "Save failed (HTTP {status})." },
  "kpi.saveFailed": { tr: "Kaydetme başarısız.", en: "Save failed." },
  "kpi.deleteFailed": { tr: "Silme başarısız.", en: "Delete failed." },
  "kpi.savedPoints": { tr: "{count} nokta kaydedildi: {label}", en: "{count} points saved: {label}" },
  "kpi.invalidDate": { tr: "Geçerli bir tarih seçin.", en: "Choose a valid date." },
  "kpi.numericValue": { tr: "Değer sayısal olmalı.", en: "The value must be numeric." },
  "kpi.bulkNoValidRows": { tr: "Yapıştırılan satırlarda geçerli tarih,değer bulunamadı.", en: "No valid date,value rows were found in the pasted text." },
  "kpi.newValue": { tr: "Yeni değer", en: "New value" },
  "kpi.metricPlaceholder": { tr: "Metrik adı (örn. Haftalık gelir)", en: "Metric name (e.g. Weekly revenue)" },
  "kpi.observedAtAria": { tr: "Gözlem zamanı", en: "Observation time" },
  "kpi.valuePlaceholder": { tr: "Değer", en: "Value" },
  "kpi.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "kpi.save": { tr: "Kaydet", en: "Save" },
  "kpi.bulkSummary": { tr: "Toplu yapıştırma (tarih,değer)", en: "Bulk paste (date,value)" },
  "kpi.bulkSave": { tr: "Toplu kaydet", en: "Save batch" },
  "kpi.metricsHeading": { tr: "Metrikler", en: "Metrics" },
  "kpi.goForecast": { tr: "tahmine git →", en: "go to forecast →" },
  "kpi.forecast": { tr: "tahmin", en: "forecast" },
  "kpi.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "kpi.emptyLabels": { tr: "Henüz KPI noktası yok. Yukarıdan ilk metriği ekleyin.", en: "No KPI points yet. Add the first metric above." },
  "kpi.pointCounts": { tr: "{numeric} sayısal / {total} toplam", en: "{numeric} numeric / {total} total" },
  "kpi.latestPoints": { tr: "{label}: son noktalar", en: "{label}: latest points" },
  "kpi.emptyPoints": { tr: "Bu metrik için henüz nokta yok.", en: "No points for this metric yet." },
  "kpiAgg.heading": { tr: "Dönemsel hesaplama kökeni", en: "Period calculation provenance" },
  "kpiAgg.intro": { tr: "Ham kaynak kayıtlarından dönem toplamlarıyla hesaplanır; yalnızca tam dönemler seriye yazılır.", en: "Calculated from raw source records using period totals; only complete periods enter the series." },
  "kpiAgg.colPeriod": { tr: "Dönem", en: "Period" },
  "kpiAgg.colStatus": { tr: "Veri kalitesi", en: "Data quality" },
  "kpiAgg.colValue": { tr: "Değer", en: "Value" },
  "kpiAgg.colRecords": { tr: "Kayıt", en: "Records" },
  "kpiAgg.status.complete": { tr: "Tam", en: "Complete" },
  "kpiAgg.status.partial": { tr: "Kısmi", en: "Partial" },
  "kpiAgg.status.not_calculable": { tr: "Hesaplanamadı", en: "Not calculable" },
  "kpiAgg.records": { tr: "{used} kullanıldı · {excluded} dışlandı", en: "{used} used · {excluded} excluded" },
  "kpiAgg.details": { tr: "Teknik köken", en: "Technical provenance" },
  "kpiAgg.method": { tr: "Yöntem", en: "Method" },
  "kpiAgg.numerator": { tr: "Pay", en: "Numerator" },
  "kpiAgg.denominator": { tr: "Payda", en: "Denominator" },
  "kpiAgg.window": { tr: "Dönem penceresi", en: "Period window" },
  "kpiAgg.sources": { tr: "Kaynak kayıtlar", en: "Source records" },
  "kpiAgg.reason.records_excluded": { tr: "Bazı kayıtlar veri kalitesi nedeniyle dışlandı", en: "Some records were excluded for data quality" },
  "kpiAgg.reason.open_period": { tr: "Dönem henüz kapanmadı", en: "Period is still open" },
  "kpiAgg.reason.coverage_truncated": { tr: "Kaynak kayıt kapsamı sınırlı", en: "Source coverage was truncated" },
  "kpiAgg.reason.no_valid_records": { tr: "Geçerli kayıt yok", en: "No valid records" },
  "kpiAgg.reason.zero_denominator": { tr: "Payda sıfır", en: "Zero denominator" },
  "kpiAgg.reason.negative_period_total": { tr: "Dönemin net toplamı eksi (iadeler satışı aşmış)", en: "Net period total is negative (returns exceeded sales)" },
  "kpiAgg.reason.incompatible_currency": { tr: "Farklı para birimleri birleştirilemez", en: "Different currencies cannot be combined" },
  "kpiAgg.reason.share_out_of_range": { tr: "Pay paydayı aşıyor (dönem/kapsam uyuşmazlığı)", en: "Numerator exceeds denominator (period/scope mismatch)" },
  "kpiAgg.reason.negative_input": { tr: "Negatif girdi", en: "Negative input" },
  "kpiAgg.reason.missing_inputs": { tr: "Gerekli girdi eksik", en: "Required input missing" },
  "kpiAgg.reason.invalid_inputs": { tr: "Geçersiz girdi", en: "Invalid input" },
  "kpi.colTime": { tr: "Zaman", en: "Time" },
  "kpi.colValue": { tr: "Değer", en: "Value" },
  "kpi.delete": { tr: "Sil", en: "Delete" },
  "kpiUpload.heading": { tr: "Dosyadan KPI yükle", en: "Upload KPI file" },
  "kpiUpload.help": { tr: "CSV/TSV/XLSX (en fazla 2 MB). Tarih, KPI ve değer sütunları başlıklardan eşlenir; hatalı satır varsa hiçbir kayıt yazılmaz.", en: "CSV/TSV/XLSX (max 2 MB). Date, KPI and value columns are mapped from headers; if any row is invalid nothing is written." },
  "kpiUpload.numberFormat": { tr: "Sayı biçimi", en: "Number format" },
  "kpiUpload.fmtAuto": { tr: "Otomatik", en: "Auto" },
  "kpiUpload.fmtTr": { tr: "1.234,56 (TR)", en: "1.234,56 (TR)" },
  "kpiUpload.fmtEn": { tr: "1,234.56 (EN)", en: "1,234.56 (EN)" },
  "kpiUpload.preview": { tr: "Önizle", en: "Preview" },
  "kpiUpload.commit": { tr: "İçe aktar", en: "Import" },
  "kpiUpload.mapping": { tr: "Eşleme: tarih {date} · biçim {format}", en: "Mapping: date {date} · format {format}" },
  "kpiUpload.formatLong": { tr: "uzun (satır başına bir KPI değeri)", en: "long (one KPI value per row)" },
  "kpiUpload.formatWide": { tr: "geniş (sütun başına bir KPI)", en: "wide (one KPI per column)" },
  "kpiUpload.summary": { tr: "{entries} nokta, {labels} KPI, {fresh} yeni, {existing} zaten kayıtlı", en: "Points: {entries} · KPIs: {labels} · new: {fresh} · already stored: {existing}" },
  "kpiUpload.imported": { tr: "{written} KPI noktası yazıldı.", en: "{written} KPI points written." },
  "kpiUpload.rowError": { tr: "Satır {row} ({column}): {message}", en: "Row {row} ({column}): {message}" },
  "kpiUpload.failed": { tr: "Yükleme başarısız.", en: "Upload failed." },
  "nav.sectorIntel": { tr: "Sektörel İstihbarat", en: "Sector Intelligence" },
  "si.subtitle": { tr: "NACE Rev. 2'nin tüm sektörleri. Her sorun kaynağıyla birlikte; çözülebilir olanı işletme verinizle analiz edip karar ve aksiyona dönüştürün.", en: "Every NACE Rev. 2 sector. Each problem with its source; analyse the solvable ones with your own data and turn them into decisions and actions." },
  "si.loading": { tr: "Yükleniyor…", en: "Loading…" },
  "si.loadFailed": { tr: "Sektör verisi yüklenemedi.", en: "Sector data could not be loaded." },
  "si.retry": { tr: "Yeniden dene", en: "Try again" },
  "si.step1": { tr: "1 · Sektörünüz", en: "1 · Your sector" },
  "si.step2": { tr: "2 · İşletmeniz", en: "2 · Your business" },
  "si.step3": { tr: "3 · Önceliğiniz", en: "3 · Your priority" },
  "si.searchPlaceholder": { tr: "Sektör ara (ör. unlu mamuller, fırın, perakende, otel)", en: "Search sector (e.g. bakery, baked goods, retail, hotel)" },
  "si.searchNoResults": { tr: "Eşleşme bulunamadı. Daha genel bir sektör adı veya ürün grubu deneyin.", en: "No match found. Try a broader industry name or product group." },
  "si.subsector": { tr: "Alt sektör", en: "Subsector" },
  "si.wholeSection": { tr: "Bölümün tamamı", en: "Whole section" },
  "si.scale": { tr: "Ölçek", en: "Scale" },
  "si.scale.micro": { tr: "Mikro (1–9)", en: "Micro (1–9)" },
  "si.scale.small": { tr: "Küçük (10–49)", en: "Small (10–49)" },
  "si.scale.medium": { tr: "Orta (50–249)", en: "Medium (50–249)" },
  "si.scale.large": { tr: "Büyük (250+)", en: "Large (250+)" },
  "si.model": { tr: "Çalışma modeli", en: "Operating model" },
  "si.model.b2b": { tr: "İşletmelere satış (B2B)", en: "Sells to businesses (B2B)" },
  "si.model.b2c": { tr: "Tüketiciye satış (B2C)", en: "Sells to consumers (B2C)" },
  "si.model.mixed": { tr: "Karma", en: "Mixed" },
  "si.model.public": { tr: "Kamu / kâr amacı gütmeyen", en: "Public / non-profit" },
  "si.pickPriorities": { tr: "Size en çok dokunan sorunları seçin (en fazla 3).", en: "Pick the problems that matter most to you (max 3)." },
  "si.save": { tr: "Başla", en: "Start" },
  "si.saving": { tr: "Kaydediliyor…", en: "Saving…" },
  "si.change": { tr: "Sektörü değiştir", en: "Change sector" },
  "si.browse": { tr: "Başka sektöre göz at", en: "Browse another sector" },
  "si.backToMine": { tr: "Kendi sektörüme dön", en: "Back to my sector" },
  "si.scopeSection": { tr: "Bu alt sektör için bölüm düzeyi analiz gösteriliyor ({name}).", en: "Section-level analysis shown for this subsector ({name})." },
  "si.scopeShared": { tr: "Benzer alt sektörün dosyası kullanılıyor ({name}).", en: "Using the dossier of a similar subsector ({name})." },
  "si.evidenceSummary": { tr: "{verified} kaynaklı · {inference} çıkarım · {hypothesis} hipotez", en: "{verified} sourced · {inference} inference · {hypothesis} hypothesis" },
  "si.ev.verified": { tr: "Kaynaklı", en: "Sourced" },
  "si.ev.inference": { tr: "Çıkarım", en: "Inference" },
  "si.ev.hypothesis": { tr: "Hipotez", en: "Hypothesis" },
  "si.topProblems": { tr: "Öne çıkan sorunlar", en: "Top problems" },
  "si.yourPriority": { tr: "Önceliğiniz", en: "Your priority" },
  "si.chain.evidence": { tr: "Kanıt", en: "Evidence" },
  "si.chain.impact": { tr: "Etki", en: "Impact" },
  "si.chain.cause": { tr: "Neden", en: "Cause" },
  "si.chain.solution": { tr: "ABYS çözümü", en: "ABYS solution" },
  "si.chain.action": { tr: "Aksiyon", en: "Action" },
  "si.chain.kpi": { tr: "Sonuç ölçümü", en: "Outcome measure" },
  "si.noSource": { tr: "Kaynak yok — doğrulanmış gerçek olarak sunulmaz.", en: "No source — not presented as a verified fact." },
  "si.analyze": { tr: "Analiz et", en: "Analyse" },
  "si.noTool": { tr: "Bu sorun için henüz veri tabanlı ABYS aracı yok; aksiyon ve ölçüm yönetim takibiyle yürütülür.", en: "No data-driven ABYS tool yet; action and measurement run through management follow-up." },
  "si.questions": { tr: "Cevapsız sorular", en: "Unanswered questions" },
  "si.needs": { tr: "Karşılanmayan ihtiyaçlar", en: "Unmet needs" },
  "si.opportunities": { tr: "Fırsatlar", en: "Opportunities" },
  "si.risks": { tr: "Riskler", en: "Risks" },
  "si.outlook": { tr: "Gelecek görünümü", en: "Outlook" },
  "si.months": { tr: "{n} ay", en: "{n} months" },
  "si.kpis": { tr: "Sektör KPI sözlüğü", en: "Sector KPI dictionary" },
  "si.costDrivers": { tr: "Maliyet sürücüleri", en: "Cost drivers" },
  "si.decisions": { tr: "Kritik kararlar", en: "Key decisions" },
  "si.sources": { tr: "Araştırma kaynakları", en: "Research sources" },
  "si.recentConnected": { tr: "bağlı veri", en: "connected data" },
  "si.tool.runConnected": { tr: "Bağlı veriyle çalıştır", en: "Run on connected data" },
  "si.tool.connectedHint": { tr: "Konnektörle senkronlanan kayıtlardan: {need}", en: "From records synced by your connectors: {need}" },
  "si.tool.measureTitle": { tr: "Sonuç ölçümü", en: "Outcome measurement" },
  "si.tool.measureHint": { tr: "Bu analiz karardan sonraki gerçek veriyle yapıldıysa, önceki kararın sonucunu veriyle ölçebilirsiniz.", en: "If this analysis uses real data from after the decision, you can measure the earlier decision's outcome with data." },
  "si.tool.measure": { tr: "Sonucu ölç: {title}", en: "Measure outcome: {title}" },
  "si.tool.measured": { tr: "Sonuç karar kaydına bağlandı", en: "Outcome linked to the decision record" },
  "si.clarityTitle": { tr: "30 saniyede sektörünüz", en: "Your sector in 30 seconds" },
  "si.clarityAction": { tr: "İlk adım: \"{problem}\" sorununu analiz et", en: "First step: analyze \"{problem}\"" },
  "si.clarityHint": { tr: "Önce örnek veriyle deneyin; kendi dosyanızı yüklediğinizde sonuç Karar Merkezi'nde sorumlu ve vadesi olan bir aksiyona dönüşür.", en: "Try it with sample data first; when you upload your own file the result becomes an action with an owner and due date in the Decision Center." },
  "si.processes": { tr: "Operasyonel süreçler", en: "Operational processes" },
  "si.outOfScope": { tr: "Bu faaliyet işletme karar zekâsı kapsamı dışında. ABYS burada uydurma içerik göstermez; işletmenize en yakın sektörü seçin.", en: "This activity is outside business decision intelligence. ABYS shows no invented content here; please pick the sector closest to your business." },
  "dash.sector.title": { tr: "Sektörünüz", en: "Your sector" },
  "dash.sector.empty": { tr: "Sektörünüzü ve alt sektörünüzü seçin: ABYS sektörünüzün kaynaklı sorunlarını gösterir ve ilk analizi örnek ya da kendi verinizle birkaç dakikada yapmanızı sağlar.", en: "Pick your sector and subsector: ABYS shows your sector's sourced problems and lets you run a first analysis on sample or your own data in minutes." },
  "dash.sector.start": { tr: "Sektörümü seç", en: "Choose my sector" },
  "dash.sector.priority": { tr: "Öncelikli sorununuz", en: "Your priority problem" },
  "dash.sector.continue": { tr: "Analize git", en: "Go to analysis" },
  "dash.sector.measurable": { tr: "{n} kararın sonucu veriyle ölçülmeyi bekliyor: aynı analizi yeni verinizle tekrar çalıştırın.", en: "{n} decision(s) await data-based outcome measurement: re-run the same analysis on your new data." },
  "si.tier": { tr: "Öncelik {n}", en: "Tier {n}" },
  "si.fresh.current": { tr: "güncel", en: "current" },
  "si.fresh.aging": { tr: "yaşlanıyor", en: "aging" },
  "si.fresh.stale": { tr: "eski — güncellenmeli", en: "stale — needs update" },
  "si.proves": { tr: "Kanıtladığı", en: "Proves" },
  "si.data": { tr: "Veri dönemi", en: "Data period" },
  "si.tool.required": { tr: "Gerekli veri (sütunlar)", en: "Required data (columns)" },
  "si.tool.optional": { tr: "isteğe bağlı", en: "optional" },
  "si.tool.method": { tr: "Analiz yöntemi", en: "Method" },
  "si.tool.runSample": { tr: "Örnek veriyle dene", en: "Try with sample data" },
  "si.tool.upload": { tr: "Kendi dosyamı yükle (CSV/XLSX/JSON)", en: "Upload my file (CSV/XLSX/JSON)" },
  "si.tool.downloadSample": { tr: "Örnek CSV indir", en: "Download sample CSV" },
  "si.tool.running": { tr: "Analiz ediliyor…", en: "Analysing…" },
  "si.tool.sampleBanner": { tr: "ÖRNEK VERİ — gerçek işletme verisi değildir. Karar vakası için kendi verinizi yükleyin.", en: "SAMPLE DATA — not real business data. Upload your own data to create a decision case." },
  "si.tool.uploadBanner": { tr: "Kendi veriniz: {name} · {used} satır kullanıldı, {rejected} satır reddedildi.", en: "Your data: {name} · {used} rows used, {rejected} rejected." },
  "si.tool.recommendation": { tr: "Karar önerisi", en: "Recommendation" },
  "si.tool.owner": { tr: "Sorumlu", en: "Owner" },
  "si.tool.due": { tr: "Hedef süre: {n} gün", en: "Due in {n} days" },
  "si.tool.successKpi": { tr: "Başarı KPI'ı", en: "Success KPI" },
  "si.tool.target": { tr: "Hedef", en: "Target" },
  "si.tool.impact": { tr: "Hesaplanan etki", en: "Calculated impact" },
  "si.tool.createCase": { tr: "Karar vakasına dönüştür", en: "Turn into a decision case" },
  "si.tool.caseCreated": { tr: "Karar vakası oluşturuldu. Karar Merkezi'nde karar verip aksiyonu sorumluya atayabilirsiniz.", en: "Decision case created. Decide in the Decision Center and assign the action to an owner." },
  "si.tool.openDecisions": { tr: "Karar Merkezi'ne git →", en: "Go to Decision Center →" },
  "si.tool.failed": { tr: "Analiz yapılamadı", en: "Analysis failed" },
  "si.tool.close": { tr: "Kapat", en: "Close" },
  "si.recent": { tr: "Son analizler", en: "Recent analyses" },
  "si.recentSample": { tr: "örnek veri", en: "sample data" },
  "si.recentUpload": { tr: "kendi veri", en: "own data" },
  "si.recentCase": { tr: "vakaya dönüştü", en: "became a case" },
  "si.focusArea": { tr: "Odak alt sektör", en: "Focus subsector" },
  "si.link.ok": { tr: "Bağlantı {date} tarihinde otomatik kontrolde açıldı.", en: "Link opened in automated check on {date}." },
  "si.link.blocked": { tr: "Bağlantı {date} otomatik kontrolünde bot korumasına takıldı; içerik web aramasıyla doğrulandı, tarayıcıda açılmalı.", en: "Link blocked automated check on {date} (bot protection); content verified via web search — open in a browser." },
  "ops.usage24h": { tr: "Son 24 saat kullanım: girdi {prompt} · çıktı {completion} (düşünme {reasoning}) token · kredi {credits}", en: "Last 24h usage: input {prompt} · output {completion} (reasoning {reasoning}) tokens · credits {credits}" },
  "ops.notReported": { tr: "sağlayıcı bildirmedi", en: "not reported by provider" },
  "ops.creditsRemaining": { tr: "kalan kredi {value}", en: "credits remaining {value}" },
  "ops.respondedModel": { tr: "yanıtlayan model {value}", en: "responding model {value}" },
  "alerts.kpi.title.risk": { tr: "KPI riski: {label} ({direction}, skor {score})", en: "KPI risk: {label} ({direction}, score {score})" },
  "alerts.kpi.title.opportunity": { tr: "KPI fırsatı: {label} ({direction}, skor {score})", en: "KPI opportunity: {label} ({direction}, score {score})" },
  "alerts.kpi.title.unclassified": { tr: "KPI aykırısı: {label} ({direction}, skor {score})", en: "KPI anomaly: {label} ({direction}, score {score})" },
  "alerts.kpi.dirAbove": { tr: "üst yönde", en: "above baseline" },
  "alerts.kpi.dirBelow": { tr: "alt yönde", en: "below baseline" },
  "alerts.kpi.baseline": { tr: "Taban: {baseline} · Skor: {score} ({direction})", en: "Baseline: {baseline} · Score: {score} ({direction})" },
  "alerts.kpi.window": { tr: "Analiz penceresi: {window} · seri: {points}", en: "Analysis window: {window} · series: {points}" },
  "alerts.kpi.source": { tr: "Kaynak: {source}", en: "Source: {source}" },
  "alerts.kpi.datasetFallback": { tr: "veri seti", en: "dataset" },
  "alerts.kpi.scope": { tr: "Kayıt: {scope}", en: "Record: {scope}" },
  "alerts.kpi.periodUnknown": { tr: "Gözlem dönemi: bilinmiyor", en: "Observation period: unknown" },
  "alerts.kpi.frequency": { tr: "Raporlama sıklığı: {value}", en: "Reporting frequency: {value}" },
  "alerts.kpi.unit": { tr: "Birim: {value}", en: "Unit: {value}" },
  "alerts.kpi.classification": { tr: "Sınıf: {value}", en: "Classification: {value}" },
  "alerts.kpi.class.risk": { tr: "risk", en: "risk" },
  "alerts.kpi.class.opportunity": { tr: "fırsat", en: "opportunity" },
  "alerts.kpi.class.unclassified": { tr: "sınıflandırılmamış", en: "unclassified (no approved KPI definition/threshold, or not crossed)" },
  "alerts.kpi.method": { tr: "Yöntem: medyan/MAD (deterministik)", en: "Method: median/MAD (deterministic)" },
  "ops.scheduler.in_process": { tr: "Zamanlayıcı: uygulama içi, {seconds} sn'de bir ({scheduled} zamanlanmış konnektör).", en: "Scheduler: in-process, every {seconds}s ({scheduled} scheduled connector(s))." },
  "ops.scheduler.external_token": { tr: "Zamanlayıcı: dış tetikleyici (ABYS_SCHEDULER_TOKEN ile cron) — {scheduled} zamanlanmış konnektör; cron'un çalıştığı buradan doğrulanamaz, gecikmiş sayısını izleyin.", en: "Scheduler: external trigger (cron with ABYS_SCHEDULER_TOKEN) — {scheduled} scheduled connector(s); cron health cannot be verified here, watch the overdue count." },
  "ops.scheduler.none": { tr: "Zamanlayıcı yapılandırılmadı: {scheduled} zamanlanmış konnektör kendiliğinden çalışmaz (ABYS_INPROCESS_SCHEDULER=1 veya ABYS_SCHEDULER_TOKEN + cron).", en: "No scheduler configured: {scheduled} scheduled connector(s) will not run on their own (ABYS_INPROCESS_SCHEDULER=1 or ABYS_SCHEDULER_TOKEN + cron)." },
  "dashboard.setupIncomplete": { tr: "Bu kurum için ABYS başlangıç ayarları tamamlanmamış.", en: "ABYS initial setup is not complete for this organization." },
  "dashboard.startSetup": { tr: "Kuruluma başla", en: "Start setup" },
  "ops.issue.ollama_down_cloud_fallback": { tr: "Yerel Ollama erişilemiyor; istekler bulut yedeğine (Gemini) yönlenir.", en: "Local Ollama is unreachable; requests fall back to the cloud provider (Gemini)." },
  "ops.issue.ollama_down": { tr: "Yerel AI motoru (Ollama, {endpoint}) erişilemiyor; AI analizi şu anda kullanılamaz.", en: "Local AI engine (Ollama, {endpoint}) is unreachable; AI analysis is currently unavailable." },
  "ops.issue.openai_missing": { tr: "{vars} tanımlı değil.", en: "{vars} not set." },
  "ops.issue.deterministic": { tr: "AI_POLICY=DEMO_DETERMINISTIC: model çağrılmıyor, gerçek AI analizi yok.", en: "AI_POLICY=DEMO_DETERMINISTIC: no model is called; there is no real AI analysis." },
  "ops.issue.evren_key_missing": { tr: "EVREN_API_KEY tanımlı değil.", en: "EVREN_API_KEY is not set." },
  "ops.issue.gemini_key_missing": { tr: "GEMINI_API_KEY tanımlı değil.", en: "GEMINI_API_KEY is not set." },
  "ops.issue.cloud_fallback_missing": { tr: "Bulut yedeği (GEMINI_API_KEY) tanımlı değil; yalnızca yerel Ollama kullanılabilir.", en: "Cloud fallback (GEMINI_API_KEY) is not set; only local Ollama can be used." },
  "ops.subtitle": { tr: "Veri, AI, entegrasyon ve kalite durumunu gerçek kayıtlardan izle.", en: "Monitor data, AI, integration and quality status from real records." },
  "ops.governance": { tr: "Yönetim ilkesi", en: "Operating principle" },
  "ops.principle": { tr: "30 saniyede netlik: yöneticiye yalnızca karar vermesi gereken 3–5 konu gösterilir.", en: "30 seconds to clarity: show executives only the 3–5 things that require a decision." },
  "ops.architecture": { tr: "Ürün mimarisi", en: "Product architecture" },
  "ops.flow.0": { tr: "Veri", en: "Data" },
  "ops.flow.1": { tr: "Anlama", en: "Understanding" },
  "ops.flow.2": { tr: "Risk", en: "Risk" },
  "ops.flow.3": { tr: "Tahmin", en: "Forecast" },
  "ops.flow.4": { tr: "Karar", en: "Decision" },
  "ops.flow.5": { tr: "Aksiyon", en: "Action" },
  "ops.statusTitle": { tr: "Canlı sistem durumu", en: "Live system status" },
  "ops.statusSub": { tr: "Her satır veritabanı kaydından veya sunucu yapılandırmasından türetilir; sabit başarı durumu yoktur.", en: "Every row is derived from database records or server configuration; there are no static success states." },
  "ops.refresh": { tr: "Yenile", en: "Refresh" },
  "ops.loading": { tr: "Durum yükleniyor…", en: "Loading status…" },
  "ops.loadError": { tr: "Durum alınamadı", en: "Status unavailable" },
  "ops.httpError": { tr: "Sunucu HTTP {status} döndürdü", en: "Server returned HTTP {status}" },
  "ops.loadFailed": { tr: "Operasyon durumu yüklenemedi (bağlantı sorunu).", en: "Could not load operations status (connection problem)." },
  "notFound.title": { tr: "Bu sayfa bulunamadı.", en: "This page could not be found." },
  "notFound.body": { tr: "Aradığınız ekran taşınmış veya hiç var olmamış olabilir.", en: "The screen you are looking for may have moved or may never have existed." },
  "notFound.dashboard": { tr: "Yönetim merkezi", en: "Command Center" },
  "notFound.login": { tr: "Giriş", en: "Sign in" },
  "ops.checkedAt": { tr: "Kontrol", en: "Checked" },
  "ops.database": { tr: "Veritabanı", en: "Database" },
  "ops.ai": { tr: "AI sağlayıcı", en: "AI provider" },
  "ops.connectors": { tr: "Konnektörler", en: "Connectors" },
  "ops.dataQuality": { tr: "Veri kalitesi karantinası", en: "Data-quality quarantine" },
  "ops.pipeline": { tr: "Senkron sonrası zekâ hattı", en: "Post-sync intelligence pipeline" },
  "ops.pipelineCounts": { tr: "Son {days} gün: {ok} başarılı, {skipped} atlandı (KPI yok), {failed} başarısız", en: "Last {days} days: {ok} succeeded, {skipped} skipped (no KPIs), {failed} failed" },
  "ops.lastFailure": { tr: "Son hata", en: "Last failure" },
  "ops.lastActivity": { tr: "Son denetim olayı", en: "Last audit event" },
  "ops.none": { tr: "yok", en: "none" },
  "ops.policy": { tr: "Politika", en: "Policy" },
  "ops.model": { tr: "Model", en: "Model" },
  "ops.credential": { tr: "Kimlik bilgisi", en: "Credential" },
  "ops.credentialSet": { tr: "tanımlı", en: "configured" },
  "ops.credentialMissing": { tr: "eksik", en: "missing" },
  "ops.reachable": { tr: "erişilebilir", en: "reachable" },
  "ops.unreachable": { tr: "erişilemiyor", en: "unreachable" },
  "ops.runs24h": { tr: "Son 24 saatte AI koşusu", en: "AI runs in last 24h" },
  "ops.validRuns": { tr: "geçerli", en: "valid" },
  "ops.failedRuns": { tr: "başarısız", en: "failed" },
  "ops.lastRealRun": { tr: "Son doğrulanmış gerçek sağlayıcı yanıtı", en: "Last verified real-provider response" },
  "ops.neverVerified": { tr: "henüz gerçek sağlayıcı yanıtı kaydı yok", en: "no real-provider response recorded yet" },
  "ops.testAi": { tr: "AI bağlantısını test et", en: "Test AI connection" },
  "ops.testing": { tr: "Test ediliyor…", en: "Testing…" },
  "ops.testOk": { tr: "Gerçek sağlayıcı yanıtı alındı", en: "Real provider response received" },
  "ops.testFail": { tr: "Test başarısız", en: "Test failed" },
  "ops.connectorCount": { tr: "Konnektör", en: "Connectors" },
  "ops.failing": { tr: "hatalı", en: "failing" },
  "ops.overdue": { tr: "gecikmiş", en: "overdue" },
  "ops.lastSuccess": { tr: "Son başarılı senkron", en: "Last successful sync" },
  "ops.pending": { tr: "bekleyen kayıt", en: "pending records" },
  "ops.oldestPending": { tr: "en eski", en: "oldest" },
  "ops.states.ok": { tr: "Çalışıyor", en: "Operational" },
  "ops.states.degraded": { tr: "Kısmi", en: "Partial" },
  "ops.states.down": { tr: "Erişilemiyor", en: "Unavailable" },
  "ops.states.not_configured": { tr: "Yapılandırılmadı", en: "Not configured" },
  "ops.states.no_data": { tr: "Kayıt yok", en: "No records" },
  "ops.areas": { tr: "Operasyon alanları", en: "Operating areas" },
  "ops.links.connectors": { tr: "Konnektörler ve senkron", en: "Connectors & sync" },
  "ops.links.quality": { tr: "Veri kalitesi", en: "Data quality" },
  "ops.links.audit": { tr: "Denetim günlüğü", en: "Audit log" },
  "ops.links.executive": { tr: "Yönetici görünümü", en: "Executive view" },
  "ops.open": { tr: "Aç", en: "Open" },
  "kpi.govHeading": { tr: "KPI tanım yönetişimi", en: "KPI definition governance" },
  "kpi.govHelp": { tr: "Keşfedilen, eşlenen, hesaplanabilir, doğrulanmış ve onaylı durumlar ayrıdır. Yapısal doğrulama formülün çalıştırıldığını kanıtlamaz; yalnızca formül/birim/eşik/hedef tutarlılığını kontrol eder. Yalnızca insan onaylı tanımlar eşik sınıflandırmasına katılır.", en: "Discovered, mapped, calculable, validated and approved states are distinct. Structural validation does not execute the formula; it checks formula/unit/threshold/target consistency. Only human-approved definitions drive threshold classification." },
  "kpi.govEmpty": { tr: "Henüz KPI tanımı yok. Aşağıdan ilk tanımı ekleyin.", en: "No KPI definitions yet. Add the first one below." },
  "kpi.govFormula": { tr: "Formül", en: "Formula" },
  "kpi.govUnit": { tr: "Birim", en: "Unit" },
  "kpi.govTarget": { tr: "Hedef", en: "Target" },
  "kpi.govWarn": { tr: "Uyarı", en: "Warning" },
  "kpi.govCritical": { tr: "Kritik", en: "Critical" },
  "kpi.govValidate": { tr: "Yapısal doğrula", en: "Validate structure" },
  "kpi.govApprove": { tr: "İncele ve onayla", en: "Review and approve" },
  "kpi.govValidateFailed": { tr: "KPI tanımı doğrulanamadı.", en: "KPI definition could not be validated." },
  "kpi.govApproveFailed": { tr: "KPI tanımı onaylanamadı.", en: "KPI definition could not be approved." },
  "kpi.state.discovered": { tr: "keşfedildi", en: "discovered" },
  "kpi.state.mapped": { tr: "eşlendi", en: "mapped" },
  "kpi.state.calculable": { tr: "hesaplanabilir", en: "calculable" },
  "kpi.state.validated": { tr: "doğrulandı", en: "validated" },
  "kpi.state.approved": { tr: "onaylı", en: "approved" },
  "kpi.undefinedHeading": { tr: "Tanımsız metrikler", en: "Metrics without a definition" },
  "kpi.undefinedHelp": { tr: "Bu metriklerde veri var ama KPI tanımı yok. Tanımsız metrikteki aykırılıklar \"sınıflandırılmamış\" kalır; risk veya fırsat denmez.", en: "These metrics have data but no KPI definition. Anomalies on them stay \"unclassified\"; they are never called a risk or an opportunity." },
  "kpi.defineAction": { tr: "Tanımla", en: "Define" },
  "kpi.defineHeading": { tr: "KPI tanımla", en: "Define a KPI" },
  "kpi.defineHelp": { tr: "Ad, veri akışındaki metrik adıyla birebir aynı olmalıdır. Yapısal doğrulama için formül, birim ve en az bir eşik gerekir; hedef, eşiklerle tutarlı olmalıdır. Aynı adlı tanım varsa güncellenir ve yeniden doğrulama ile onay gerekir.", en: "The name must exactly match the metric name in the data flow. Structural validation needs a formula, a unit and at least one threshold; the target must be consistent with the thresholds. An existing definition with the same name is updated and needs validation and approval again." },
  "kpi.defineProvenance": { tr: "Onaydan sonra kaydedilen gözlemler ve yeniden içe aktarılan konnektör/dosya kayıtları bu tanım sürümüyle damgalanır ve sınıflandırılır. Geçmiş gözlemler sessizce yeniden etiketlenmez.", en: "Observations recorded after approval, and connector/file records imported again, are stamped with this definition version and classified. Past observations are never silently relabelled." },
  "kpi.defineName": { tr: "Metrik adı", en: "Metric name" },
  "kpi.defineFormula": { tr: "Formül (örn. iade adedi / sipariş adedi)", en: "Formula (e.g. returns / orders)" },
  "kpi.defineUnit": { tr: "Birim (örn. %, TRY, adet)", en: "Unit (e.g. %, TRY, count)" },
  "kpi.defineTarget": { tr: "Hedef", en: "Target" },
  "kpi.defineWarn": { tr: "Uyarı eşiği", en: "Warning threshold" },
  "kpi.defineCritical": { tr: "Kritik eşik", en: "Critical threshold" },
  "kpi.defineFrequency": { tr: "Raporlama sıklığı (örn. günlük)", en: "Reporting frequency (e.g. daily)" },
  "kpi.defineSubmit": { tr: "Tanımı kaydet", en: "Save definition" },
  "kpi.defineSaved": { tr: "Tanım kaydedildi: {name}. Sırada yapısal doğrulama ve onay var.", en: "Definition saved: {name}. Next: structural validation and approval." },
  "kpi.defineFailed": { tr: "Tanım kaydedilemedi.", en: "The definition could not be saved." },
  "kpi.defineNeedName": { tr: "Metrik adı gerekir.", en: "A metric name is required." },
  "kpi.defineNumeric": { tr: "Hedef ve eşikler sayısal olmalı.", en: "Target and thresholds must be numeric." },
  "ask.subtitle": { tr: "ABYS yalnızca kurumun kendi kayıtlarından ve erişim izniniz olan belgelerden cevap verir. Her ifade kaynağıyla gelir; kanıt yoksa bunu açıkça söyler.", en: "ABYS answers only from the institution's own records and documents you are permitted to access. Every statement arrives with its source; when there is no evidence it says so plainly." },
  "ask.placeholder": { tr: "Örn: Hangi aksiyonlar gecikti?", en: "Example: Which actions are overdue?" },
  "ask.example.risk": { tr: "Bugün en kritik operasyonel risk nedir?", en: "What is today's most critical operational risk?" },
  "ask.example.openRisks": { tr: "Şu an açık olan riskler hangileri?", en: "Which risks are currently open?" },
  "ask.example.overdue": { tr: "Hangi aksiyonlar gecikmiş durumda?", en: "Which actions are overdue?" },
  "ask.example.pending": { tr: "Bekleyen kararlar neler?", en: "Which decisions are pending?" },
  "ask.example.kpi": { tr: "Hangi KPI'larda hedeften sapma var?", en: "Which KPIs deviate from target?" },
  "ask.example.cash": { tr: "Nakit ve alacaklarda dikkat edilmesi gereken bir durum var mı?", en: "Is there anything to watch in cash and receivables?" },
  "ask.example.dataQuality": { tr: "Veri kalitesi sorunları neler?", en: "What are the data quality issues?" },
  "ask.example.decision": { tr: "Yönetimin bugün vermesi gereken karar nedir?", en: "What decision should leadership make today?" },
  "ask.submit": { tr: "Sor", en: "Ask" },
  "ask.busy": { tr: "Yanıtlanıyor…", en: "Answering…" },
  "ask.sessionRequired": { tr: "Bu sayfa kurumsal oturum gerektirir. Lütfen giriş yapın.", en: "This page requires an institutional session. Please sign in." },
  "ask.failed": { tr: "Cevap alınamadı.", en: "No answer could be retrieved." },
  "ask.label.fact": { tr: "Kayıt", en: "Record" },
  "ask.label.derived": { tr: "Hesaplanan", en: "Calculated" },
  "ask.label.inference": { tr: "Çıkarım", en: "Inference" },
  "ask.label.recommendation": { tr: "Öneri", en: "Recommendation" },
  "ask.statementSource": { tr: "kaynak: {source}", en: "source: {source}" },
  "ask.synthesisBy": { tr: "{provider} ile kanıta dayalı sentez", en: "Evidence-grounded synthesis \u00b7 {provider}" },
  "ask.answerEvidence": { tr: "Cevap dayanakları:", en: "Answer evidence:" },
  "ask.sourcesHeading": { tr: "Kaynaklar ({count})", en: "Sources ({count})" },
  "commandCenter.heading": { tr: "Yönetim komuta merkezi", en: "Executive command center" },
  "commandCenter.modules": { tr: "Komuta merkezi bölümleri", en: "Command center modules" },
  "commandCenter.moduleOverview": { tr: "Yönetici Özeti", en: "Executive Overview" },
  "commandCenter.moduleCritical": { tr: "Kritik İstihbarat", en: "Critical Intelligence" },
  "commandCenter.moduleDecision": { tr: "Karar Merkezi", en: "Decision Center" },
  "commandCenter.moduleRisk": { tr: "Risk Merkezi", en: "Risk Center" },
  "commandCenter.moduleOverviewHint": {
    tr: "Yönetici brifingi ve gerçek öngörü önizlemesi.",
    en: "Executive brief and the real forecast preview.",
  },
  "commandCenter.moduleCriticalHint": {
    tr: "Kritik ve uyarı seviyeli açık sinyaller.",
    en: "Critical and warning-level open signals.",
  },
  "commandCenter.moduleDecisionHint": {
    tr: "Açık kararlar, güven düzeyleri ve kötüleşmeyen ölçülmüş sonuçlar.",
    en: "Open decisions, confidence levels, and measured non-worsened outcomes.",
  },
  "commandCenter.moduleRiskHint": {
    tr: "Risk dağılımı, geciken aksiyonlar ve kötüleşen sonuçlar.",
    en: "Risk distribution, overdue actions, and worsened outcomes.",
  },
  "commandCenter.riskDistribution": { tr: "Risk dağılımı", en: "Risk distribution" },
  "commandCenter.signalsTotal": { tr: "Toplam açık sinyal", en: "Total open signals" },
  // Ufuk 1 adımdır; serinin sıklığı (gün/hafta/ay) veriye bağlıdır, "hafta" varsayılmaz.
  "commandCenter.forecastEyebrow": { tr: "Öngörü — sonraki dönem", en: "Forecast — next period" },
  "commandCenter.forecastDetail": { tr: "tahmin detayı →", en: "forecast detail →" },
  "commandCenter.forecastExpected": { tr: "beklenen · aralık {low}–{high}", en: "expected · range {low}–{high}" },
  "commandCenter.forecastAnomaly": { tr: "Erken uyarı: {count} seride sapma tespit edildi.", en: "Early warning: deviations detected in {count} series." },
  "commandCenter.forecastNoAnomaly": { tr: "Erken uyarı: mevcut serilerde belirgin sapma yok.", en: "Early warning: no significant deviation in current series." },
  "commandCenter.overdueDays": { tr: "{days} gün gecikti", en: "{days} days overdue" },
  "commandCenter.loading": { tr: "Komuta merkezi yükleniyor…", en: "Loading command center…" },
  "commandCenter.error": { tr: "Komuta merkezi yüklenemedi.", en: "The command center could not be loaded." },
  "commandCenter.errorTimeout": { tr: "Komuta merkezi zaman aşımına uğradı.", en: "The command center timed out." },
  "commandCenter.errorHttp": { tr: "Komuta merkezi sunucusu yanıt veremedi.", en: "The command center server did not respond successfully." },
  "commandCenter.errorInvalid": { tr: "Komuta merkezi verisi geçersiz veya eksik.", en: "The command center data was invalid or incomplete." },
  "commandCenter.errorNetwork": { tr: "Komuta merkezine ulaşılamadı.", en: "The command center could not be reached." },
  "commandCenter.retry": { tr: "Yeniden dene", en: "Retry" },
  "commandCenter.lastActivity": { tr: "Son faaliyet: {time}", en: "Last activity: {time}" },
  "commandCenter.noActivity": { tr: "Faaliyet yok", en: "No activity" },
  "commandCenter.dataStatus": { tr: "Veri durumu", en: "Data status" },
  "commandCenter.blockOpportunities": { tr: "Fırsatlar ({count})", en: "Opportunities ({count})" },
  "commandCenter.emptyOpportunities": {
    tr: "Açık fırsat yok. Fırsat, onaylı KPI tanımında hedefin iyi yönde aşılmasıyla oluşur.",
    en: "No open opportunities. An opportunity requires an approved KPI definition whose target is exceeded in the good direction.",
  },
  "commandCenter.notice.no_data": {
    tr: "Henüz KPI gözlemi yok: bu ekrandaki zekâ, veri bağlandığında oluşur.",
    en: "No KPI observations yet: intelligence on this screen appears once data is connected.",
  },
  "commandCenter.notice.no_kpi_mapping": {
    tr: "Bağlı veri var ancak KPI gözlemi yok: anomali ve tahmin için konnektörde KPI alanı eşleyin. Sektörel İstihbarat araçları bağlı veriyle şimdiden çalışır.",
    en: "Connected data exists but there are no KPI observations: map KPI fields in the connector for anomalies and forecasts. Sector Intelligence tools already run on connected data.",
  },
  "commandCenter.notice.stale_data": {
    tr: "Son KPI gözlemi {value} gün önce: değerlendirmeler güncel olmayabilir.",
    en: "Last KPI observation was {value} days ago: assessments may be out of date.",
  },
  "commandCenter.notice.sync_failed": {
    tr: "{value} konnektörün son senkronu başarısız: bu kaynaklardan yeni veri gelmiyor.",
    en: "{value} connector(s) failed their last sync: no new data from these sources.",
  },
  "commandCenter.notice.pipeline_failed": {
    tr: "{value} kaynakta veri alındı ancak zekâ hattı başarısız: yeni sinyal/vaka üretilmedi.",
    en: "{value} source(s) ingested data but the intelligence pipeline failed: no new signals/cases.",
  },
  "commandCenter.notice.quality_pending": {
    tr: "{value} kayıt veri kalitesi karantinasında bekliyor (hesaplara dahil değil).",
    en: "{value} record(s) waiting in data-quality quarantine (excluded from calculations).",
  },
  "commandCenter.notice.sector_focus_missing": { tr: "Sektörünüzü seçin: ABYS sektörünüzün kanıtlı sorunlarını gösterir ve ilk analizinizi örnek veya kendi verinizle yapar →", en: "Choose your sector: ABYS shows your sector's evidence-backed problems and runs your first analysis with sample or your own data →" },
  "commandCenter.notice.kpi_undefined": {
    tr: "{value} metrikte aykırılık var ancak onaylı KPI tanımı yok (ör. {subject}): risk/fırsat sınıflandırılamaz. Hedef ve eşikleri tanımlayın →",
    en: "{value} metric(s) show anomalies but have no approved KPI definition (e.g. {subject}): risk/opportunity cannot be classified. Define targets and thresholds →",
  },
  "commandCenter.notice.ai_unreachable": {
    tr: "AI motoru yapılandırılmış ancak şu anda erişilemiyor: AI yorumları üretilemez; sayılar ve sinyaller deterministik hesaplanır.",
    en: "AI engine is configured but currently unreachable: no AI interpretations; numbers and signals are computed deterministically.",
  },
  "commandCenter.notice.ai_unavailable": {
    tr: "AI sağlayıcı yapılandırılmadı: AI yorumları yok; sayılar ve sinyaller deterministik hesaplanır.",
    en: "AI provider not configured: no AI interpretations; numbers and signals are computed deterministically.",
  },
  "commandCenter.focusKickerRecommended": { tr: "Önerilen aksiyon", en: "Recommended action" },
  "commandCenter.focusKickerNext": { tr: "Sıradaki adım", en: "Next step" },
  "commandCenter.briefDetail": { tr: "En kritik açık vaka: {condition}", en: "Most critical open case: {condition}" },
  "commandCenter.ctaReviewDecision": { tr: "Kararı incele ve karar ver", en: "Review the case and decide" },
  "commandCenter.ctaDecisionCenter": { tr: "Karar Merkezi'ne git", en: "Go to Decision Center" },
  "commandCenter.focusDecisionTitle": { tr: "En kritik açık kararı inceleyin: {title}", en: "Review the most critical open decision: {title}" },
  "commandCenter.focusDecisionDetail": { tr: "{severity} öncelik · güven %{confidence}", en: "{severity} priority · confidence {confidence}%" },
  "commandCenter.focusSignalTitle": { tr: "En yüksek öncelikli sinyali inceleyin: {title}", en: "Review the highest-priority signal: {title}" },
  "commandCenter.focusSignalDetail": { tr: "{severity} seviye açık sinyal", en: "{severity} level open signal" },
  "commandCenter.ctaReviewSignals": { tr: "Sinyalleri incele", en: "Review signals" },
  "commandCenter.focusActionTitle": { tr: "Açık aksiyonun durumunu kontrol edin: {title}", en: "Check the status of the open action: {title}" },
  "commandCenter.focusActionDetail": { tr: "Sorumlu: {owner}", en: "Owner: {owner}" },
  "commandCenter.ctaReviewActions": { tr: "Aksiyonları incele", en: "Review actions" },
  "commandCenter.focusOutcomeTitle": { tr: "Son ölçülen sonucu ve kurumsal dersi gözden geçirin.", en: "Review the most recent measured outcome and institutional lesson." },
  "commandCenter.focusOutcomeDetail": { tr: "{outcome} olarak kaydedildi.", en: "Recorded as {outcome}." },
  "commandCenter.ctaReviewOutcome": { tr: "Sonuç kaydını incele", en: "Review the outcome record" },
  "commandCenter.sourceDecision": { tr: "Karar", en: "Decision" },
  "commandCenter.sourceSignal": { tr: "Sinyal", en: "Signal" },
  "commandCenter.sourceAction": { tr: "Aksiyon", en: "Action" },
  "commandCenter.sourceOutcome": { tr: "Sonuç", en: "Outcome" },
  "commandCenter.metaConfidence": { tr: "{severity} · güven %{confidence}", en: "{severity} · confidence {confidence}%" },
  "commandCenter.metaSeverity": { tr: "{severity} seviye", en: "{severity} level" },
  "commandCenter.statusInProgress": { tr: "Yürütülüyor", en: "In progress" },
  "commandCenter.statusOpen": { tr: "Açık", en: "Open" },
  "commandCenter.metaStatusOwner": { tr: "{status} · {owner}", en: "{status} · {owner}" },
  "commandCenter.focusHeading": { tr: "30 Saniyelik odak", en: "30-Second focus" },
  "commandCenter.focusSubheading": { tr: "Önce karar, sonra yürütme", en: "Decision first, execution second" },
  "commandCenter.developmentsHeading": { tr: "Öne çıkan gelişmeler", en: "Prominent developments" },
  "commandCenter.viewAll": { tr: "tümü →", en: "all →" },
  "commandCenter.statDecisions": { tr: "Dikkat bekleyen karar", en: "Decisions awaiting attention" },
  "commandCenter.statSignals": { tr: "Kritik / uyarı sinyal", en: "Critical / warning signals" },
  "commandCenter.statActions": { tr: "Açık aksiyon", en: "Open actions" },
  "commandCenter.statImproved": { tr: "İyileşme sağlanan sonuç", en: "Outcomes improved" },
  "commandCenter.blockDecisions": { tr: "Onayınızı bekleyen kararlar", en: "Decisions awaiting your approval" },
  "commandCenter.emptyDecisions": { tr: "Bekleyen karar yok.", en: "No pending decisions." },
  "commandCenter.blockDecisionOutcomes": { tr: "Kötüleşmeyen karar sonuçları", en: "Non-worsened decision outcomes" },
  "commandCenter.emptyDecisionOutcomes": { tr: "Kötüleşmeyen ölçülmüş sonuç yok.", en: "No measured non-worsened outcomes." },
  "commandCenter.blockCriticalSignals": { tr: "Kritik ve uyarı sinyalleri", en: "Critical and warning signals" },
  "commandCenter.emptyCriticalSignals": { tr: "Kritik veya uyarı seviyeli açık sinyal yok.", en: "No critical or warning-level open signals." },
  "commandCenter.emptyBrief": { tr: "Açık karar brifingi yok.", en: "No open decision brief." },
  "dailyBrief.heading": { tr: "Günlük yönetici brifingi · 30 Saniyede netlik", en: "Daily executive briefing · 30 Seconds to clarity" },
  "dailyBrief.loading": { tr: "Brifing hazırlanıyor…", en: "Preparing briefing…" },
  "dailyBrief.error": { tr: "Brifing yüklenemedi.", en: "The briefing could not be loaded." },
  "dailyBrief.retry": { tr: "Tekrar dene", en: "Try again" },
  "dailyBrief.aiButton": { tr: "AI ile özetle", en: "Summarize with AI" },
  "dailyBrief.recordsButton": { tr: "Kayıt tabanlı görünüm", en: "Records view" },
  "dailyBrief.synthesisRecords": { tr: "Kayıt tabanlı · model çağrılmadı", en: "Records-based · no model call" },
  "dailyBrief.synthesisLlm": { tr: "AI özeti · {provider} · kanıt kontrolünden geçti", en: "AI summary · {provider} · evidence-checked" },
  "dailyBrief.slot.status": { tr: "Mevcut durum", en: "Current status" },
  "dailyBrief.slot.risk": { tr: "Öncelikli risk", en: "Priority risk" },
  "dailyBrief.slot.impact": { tr: "Olası etki", en: "Possible impact" },
  "dailyBrief.slot.focus": { tr: "Yönetim odağı", en: "Management focus" },
  "dailyBrief.slot.followup": { tr: "Önerilen takip", en: "Suggested follow-up" },
  "dailyBrief.basis.organization": { tr: "Şirket verisi", en: "Company data" },
  "dailyBrief.basis.sector": { tr: "Sektör bağlamı", en: "Sector context" },
  "dailyBrief.basis.data_gap": { tr: "Veri yetersiz", en: "Data gap" },
  "dailyBrief.label.fact": { tr: "Olgu", en: "Fact" },
  "dailyBrief.label.inference": { tr: "Çıkarım", en: "Inference" },
  "dailyBrief.label.hypothesis": { tr: "Hipotez", en: "Hypothesis" },
  "dailyBrief.label.recommendation": { tr: "Öneri", en: "Recommendation" },
  "dailyBrief.noOperationalData": { tr: "Kurumun doğrulanmış operasyonel verisi yok. Brifing şirket performansı, güncel olay veya gerçekleşmiş risk göstermez; sektör bilgisi yalnızca bağlamdır.", en: "No verified operational company data. The briefing shows no company performance, current events or realized risk; sector information is context only." },
  "dailyBrief.noSectorContext": { tr: "Sektör profili tanımlı değil; sektör odağını Sektör İstihbaratı ekranından seçebilirsiniz.", en: "No sector profile is configured; choose a sector focus on the Sector Intelligence screen." },
  "dailyBrief.packMismatch": { tr: "Sektör paketi sürümü uyuşmuyor: onaylı profil v{confirmed}, katalog v{catalog}. Yeni KPI tanımları bu profile uygulanmadı.", en: "Industry pack version mismatch: confirmed profile v{confirmed}, catalog v{catalog}. New KPI definitions were not applied to this profile." },
  "dailyBrief.separation": { tr: "Şirket verisi ve sektör bağlamı ayrı etiketlenir; sektörel bilgi şirketin gerçekleşmiş performansı değildir.", en: "Company data and sector context are labelled separately; sector information is not the company's realized performance." },
  "dailyBrief.sources": { tr: "Kaynaklar", en: "Sources" },
  "dailyBrief.sectorNace": { tr: "NACE {code} · {name}", en: "NACE {code} · {name}" },
  "dailyBrief.sectorPack": { tr: "Paket {label} v{version}", en: "Pack {label} v{version}" },
  "dailyBrief.scale.micro": { tr: "Mikro", en: "Micro" },
  "dailyBrief.scale.small": { tr: "Küçük", en: "Small" },
  "dailyBrief.scale.medium": { tr: "Orta", en: "Medium" },
  "dailyBrief.scale.large": { tr: "Büyük", en: "Large" },
  "dailyBrief.model.b2b": { tr: "B2B", en: "B2B" },
  "dailyBrief.model.b2c": { tr: "B2C", en: "B2C" },
  "dailyBrief.model.mixed": { tr: "Karma", en: "Mixed" },
  "dailyBrief.model.public": { tr: "Kamu", en: "Public sector" },
  "dailyBrief.note.provider_unsupported": { tr: "Seçili AI sağlayıcısı brifing sentezini desteklemiyor; kayıt tabanlı brifing gösteriliyor.", en: "The selected AI provider does not support briefing synthesis; showing the records-based briefing." },
  "dailyBrief.note.llm_unavailable": { tr: "AI özeti şu an kullanılamıyor; kayıt tabanlı brifing gösteriliyor.", en: "The AI summary is unavailable right now; showing the records-based briefing." },
  "dailyBrief.note.llm_output_rejected": { tr: "AI çıktısı kanıt kontrolünden geçemedi; kayıt tabanlı brifing gösteriliyor.", en: "The AI output failed the evidence check; showing the records-based briefing." },
  "dailyBrief.note.ai_gate": { tr: "AI kullanım sınırı nedeniyle model çağrılmadı; kayıt tabanlı brifing gösteriliyor.", en: "The model was not called because of the AI usage limit; showing the records-based briefing." },
  "commandCenter.blockSignals": { tr: "Öne çıkan riskler ve sinyaller", en: "Top risks and signals" },
  "commandCenter.emptySignals": { tr: "Açık sinyal yok.", en: "No open signals." },
  "commandCenter.blockActions": { tr: "Yürütmedeki aksiyonlar", en: "Actions in execution" },
  "commandCenter.blockActionsOverdue": { tr: "Yürütmedeki aksiyonlar · {count} geciken", en: "Actions in execution · {count} overdue" },
  "commandCenter.emptyActions": { tr: "Açık aksiyon yok.", en: "No open actions." },
  "commandCenter.emptyOverdue": { tr: "Geciken açık aksiyon yok.", en: "No overdue open actions." },
  "commandCenter.blockOutcomes": { tr: "Son ölçülen sonuçlar", en: "Latest measured outcomes" },
  "commandCenter.emptyOutcomes": { tr: "Henüz sonuç kaydı yok.", en: "No outcome records yet." },
  "commandCenter.blockWorsened": { tr: "Kötüleşen sonuçlar", en: "Worsened outcomes" },
  "commandCenter.emptyWorsened": { tr: "Kötüleşen sonuç kaydı yok.", en: "No worsened outcomes." },
  "commandCenter.briefHeading": { tr: "Yönetici brifingi · En kritik vaka", en: "Executive briefing · Most critical case" },
  "commandCenter.briefConfidence": { tr: "Güven %{confidence}", en: "Confidence {confidence}%" },
  "commandCenter.briefCurrent": { tr: "Mevcut durum", en: "Current condition" },
  "commandCenter.briefImpact": { tr: "İş etkisi", en: "Business impact" },
  "commandCenter.briefNext": { tr: "Aksiyon alınmazsa", en: "If no action is taken" },
  "commandCenter.briefRecommended": { tr: "Önerilen aksiyon", en: "Recommended action" },
  "commandCenter.briefRationale": { tr: "Güven gerekçesi", en: "Confidence rationale" },
  "commandCenter.briefCalibration": { tr: "Geçmiş kalibrasyon", en: "Past calibration" },
  "commandCenter.evidenceHeading": { tr: "Kanıt", en: "Evidence" },
  "commandCenter.calibrationMeasured": { tr: "Geçmişte bu güven düzeyinde ({count} sonuç) iyileşme %{rate} · {note}", en: "At this confidence level historically ({count} outcomes) improvement {rate}% · {note}" },
  "commandCenter.calibrationInsufficient": { tr: "Kalibrasyon için kanıt yetersiz · bu kovada {count}/{threshold} sonuç", en: "Not enough evidence for calibration · {count}/{threshold} outcomes in this bucket" },
  "commandCenter.calibrationNoteOverconfident": { tr: "geçmişte bu güven düzeyi fazla iyimser çıktı", en: "this confidence level proved too optimistic in the past" },
  "commandCenter.calibrationNoteAligned": { tr: "geçmişte bu güven düzeyi tutarlı çıktı", en: "this confidence level proved consistent in the past" },
  "commandCenter.calibrationNoteUnderconfident": { tr: "geçmişte bu güven düzeyi temkinli kaldı", en: "this confidence level stayed cautious in the past" },
  "commandCenter.reliabilityVerified": { tr: "doğrulanmış", en: "verified" },
  "commandCenter.reliabilityEstimated": { tr: "tahmini", en: "estimated" },
  "commandCenter.reliabilityUnknown": { tr: "bilinmiyor", en: "unknown" },
  "commandCenter.severityCritical": { tr: "Kritik", en: "Critical" },
  "commandCenter.severityWarning": { tr: "Uyarı", en: "Warning" },
  "commandCenter.severityInfo": { tr: "Bilgi", en: "Info" },
  "commandCenter.outcomeImproved": { tr: "İyileşti", en: "Improved" },
  "commandCenter.outcomeUnchanged": { tr: "Değişmedi", en: "Unchanged" },
  "commandCenter.outcomeWorsened": { tr: "Kötüleşti", en: "Worsened" },
};

export function parseLocale(value: string | null | undefined): Locale {
  const token = String(value ?? "").trim().toLowerCase();
  return (LOCALES as readonly string[]).includes(token) ? (token as Locale) : DEFAULT_LOCALE;
}

/** Eksik anahtar Türkçe metne düşer; hiç yoksa anahtarın kendisi döner. */
export function t(
  locale: Locale,
  key: ShellKey,
  params?: Record<string, string | number>
): string {
  const entry = DICTIONARY[key];
  if (!entry) return key;
  const template = entry[locale] ?? entry[DEFAULT_LOCALE];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] !== undefined ? String(params[name]) : match
  );
}

export function shellKeys(): ShellKey[] {
  return Object.keys(DICTIONARY) as ShellKey[];
}

/** Tarayıcıda dili saklar (çerez + localStorage); sunucu çerezi okur. */
export function persistLocale(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  // Büyük harf dönüşümü (Türkçe İ/ı) ve ekran okuyucular için belge dili de güncellenir.
  document.documentElement.lang = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // localStorage kapalıysa çerez yeterli.
  }
  window.dispatchEvent(new Event(LOCALE_EVENT));
}

/** useSyncExternalStore aboneliği — dil değişimini ve sekmeler arası bildirimi dinler. */
export function subscribeLocale(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LOCALE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(LOCALE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function readLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const cookie = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${LOCALE_COOKIE}=`));
  if (cookie) return parseLocale(decodeURIComponent(cookie.slice(LOCALE_COOKIE.length + 1)));
  try {
    return parseLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return DEFAULT_LOCALE;
  }
}
