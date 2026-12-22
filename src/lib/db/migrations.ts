/**
 * Sıralı şema migration'ları. Kural: yayınlanmış migration DEĞİŞTİRİLMEZ,
 * yeni değişiklik yeni migration olarak eklenir. Tüm iş varlıkları org_id
 * taşır (kurum izolasyonu). Tam varlık listesi: docs/DATA_MODEL.md.
 */
export interface Migration {
  id: number;
  name: string;
  sql: string;
  /** Doluysa migration ancak bu ortam değişkeni tam olarak "true" iken uygulanır. */
  approvalEnv?: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "cekirdek: organizasyon, kullanici, oturum, denetim",
    sql: `
      CREATE TABLE organizations (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        sector_id  TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE users (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        email         TEXT NOT NULL UNIQUE,
        display_name  TEXT NOT NULL,
        role          TEXT NOT NULL, -- board|ceo|clevel|dept_manager|risk_manager|analyst|auditor|data_admin|sys_admin
        password_hash TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'active', -- active|disabled
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX users_org ON users(org_id);

      CREATE TABLE sessions (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users(id),
        org_id     TEXT NOT NULL REFERENCES organizations(id),
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX sessions_user ON sessions(user_id);

      CREATE TABLE audit_events (
        id         TEXT PRIMARY KEY,
        org_id     TEXT NOT NULL REFERENCES organizations(id),
        actor      TEXT NOT NULL,
        type       TEXT NOT NULL,
        summary    TEXT NOT NULL,
        detail     TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX audit_org_time ON audit_events(org_id, created_at DESC);
    `,
  },
  {
    id: 2,
    name: "karar varliklari: vakalar ve karar kayitlari",
    sql: `
      -- Vaka icerigi JSONB'de tutulur (kanit zinciri, secenekler, karsi senaryo
      -- yapisi hala evrimlesiyor); sorgulanan alanlar kolon olarak acildi.
      CREATE TABLE decision_cases (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        sector_id   TEXT NOT NULL,
        category_id TEXT NOT NULL,
        severity    TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'open', -- open|decided
        title       TEXT NOT NULL,
        confidence  INTEGER NOT NULL,
        payload     JSONB NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX cases_org_sector ON decision_cases(org_id, sector_id, status);

      CREATE TABLE decision_records (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        case_id      TEXT NOT NULL REFERENCES decision_cases(id),
        sector_id    TEXT NOT NULL,
        choice       TEXT NOT NULL, -- accepted|rejected|modified
        decided_by   TEXT NOT NULL,
        payload      JSONB NOT NULL,
        outcome      JSONB,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX records_org_sector ON decision_records(org_id, sector_id, created_at DESC);
    `,
  },
  {
    id: 3,
    name: "veri katmani: veri setleri, kpi degerleri, sinyaller",
    sql: `
      CREATE TABLE datasets (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        sector_id    TEXT NOT NULL,
        source_label TEXT NOT NULL,      -- dosya adi / kaynak etiketi
        raw_content  TEXT NOT NULL,      -- ham girdi korunur (veri soyu)
        ingested_by  TEXT NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX datasets_org ON datasets(org_id, sector_id, created_at DESC);

      CREATE TABLE kpi_values (
        id         TEXT PRIMARY KEY,
        org_id     TEXT NOT NULL REFERENCES organizations(id),
        dataset_id TEXT NOT NULL REFERENCES datasets(id),
        label      TEXT NOT NULL,
        value      TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX kpi_org_label ON kpi_values(org_id, label, created_at DESC);

      CREATE TABLE signals (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        sector_id   TEXT NOT NULL,
        dataset_id  TEXT REFERENCES datasets(id), -- hangi veriden dogdu (soy)
        category_id TEXT NOT NULL,
        severity    TEXT NOT NULL,
        title       TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'open',
        payload     JSONB NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX signals_org ON signals(org_id, sector_id, status);
    `,
  },
  {
    id: 4,
    name: "yurutme katmani: aksiyonlar, sonuclar, dersler",
    sql: `
      -- Karar -> hesap verebilir aksiyon. Her aksiyon kararina baglidir
      -- (ABYS genel gorev yoneticisi degildir; koken zinciri korunur).
      CREATE TABLE actions (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        decision_id  TEXT NOT NULL REFERENCES decision_records(id),
        case_id      TEXT NOT NULL REFERENCES decision_cases(id),
        title        TEXT NOT NULL,
        owner        TEXT NOT NULL,
        due_at       TIMESTAMPTZ,
        status       TEXT NOT NULL DEFAULT 'open', -- open|in_progress|done|cancelled
        progress_note TEXT,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX actions_org ON actions(org_id, status);

      -- Gerceklesen sonuc: beklenen ile kiyas, kurumsal ders
      CREATE TABLE outcomes (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        decision_id TEXT NOT NULL REFERENCES decision_records(id),
        result      TEXT NOT NULL, -- improved|unchanged|worsened
        note        TEXT NOT NULL,
        lesson      TEXT,          -- kurumsal hafizaya gececek ders
        recorded_by TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX outcomes_org ON outcomes(org_id, created_at DESC);
    `,
  },
  {
    id: 5,
    name: "model calisma kaydi: her AI kosusunun izi",
    sql: `
      -- Her AI koşusu izlenir (master plan md.19): hangi sağlayıcı/model üretti,
      -- ne kadar sürdü, çıktı doğrulamadan geçti mi. İzlenebilirlik + benchmark.
      CREATE TABLE model_runs (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        task_type     TEXT NOT NULL,   -- decision_cases | risk_assessment | briefing | extract
        provider      TEXT NOT NULL,   -- ollama | gemini | deterministic
        model         TEXT,
        policy        TEXT,            -- LOCAL_ONLY | CLOUD_ALLOWED | CLOUD_ONLY
        latency_ms    INTEGER,
        output_valid  BOOLEAN,
        result_count  INTEGER,
        actor         TEXT,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX model_runs_org ON model_runs(org_id, task_type, created_at DESC);
    `,
  },
  {
    id: 6,
    name: "kurumsal hafiza: belgeler ve parcalar (RAG temeli)",
    sql: `
      CREATE TABLE documents (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        title        TEXT NOT NULL,
        source_type  TEXT NOT NULL,          -- txt | md | csv | policy | report
        mime         TEXT,
        byte_size    INTEGER,
        uploaded_by  TEXT NOT NULL,
        -- Yetki-farkindalikli erisim: hangi roller okuyabilir (bos = tum roller)
        allowed_roles TEXT[],
        version      INTEGER NOT NULL DEFAULT 1,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX documents_org ON documents(org_id, created_at DESC);

      -- Parcalar: atif verilebilir en kucuk birim (belge + sira + metin).
      -- embedding kolonu simdilik NULL; semantik erisim eklendiginde doldurulur
      -- (arayuz ayni kalir, yalnizca siralama degisir).
      CREATE TABLE document_chunks (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        text        TEXT NOT NULL,
        embedding   TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX chunks_doc ON document_chunks(document_id, chunk_index);
      CREATE INDEX chunks_org ON document_chunks(org_id);
    `,
  },
  {
    id: 7,
    name: "senaryo laboratuvari: kaydedilen senaryolar",
    sql: `
      CREATE TABLE scenarios (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        sector_id    TEXT NOT NULL,
        template_id  TEXT NOT NULL,
        name         TEXT NOT NULL,
        inputs       JSONB NOT NULL,   -- kullanici degiskenleri
        results      JSONB NOT NULL,   -- deterministik hesap ciktisi (taban/iyimser/kotumser)
        formula_text TEXT NOT NULL,    -- kullanilan formul (izlenebilirlik)
        created_by   TEXT NOT NULL,
        case_id      TEXT REFERENCES decision_cases(id), -- Karar Merkezi'ne baglanti
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX scenarios_org ON scenarios(org_id, created_at DESC);
    `,
  },
  {
    id: 8,
    name: "entegrasyon: webhook sirlari ve teslimat kayitlari",
    sql: `
      -- Kurum basina webhook sirri (HMAC imza dogrulamasi icin)
      CREATE TABLE webhook_secrets (
        org_id     TEXT PRIMARY KEY REFERENCES organizations(id),
        secret     TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        rotated_at TIMESTAMPTZ
      );

      -- Teslimat kaydi: idempotency (ayni anahtar iki kez islenmez) +
      -- replay korumasi + hiz siniri sayimi icin zaman damgali kayit.
      CREATE TABLE webhook_deliveries (
        id              TEXT PRIMARY KEY,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        idempotency_key TEXT NOT NULL,
        signature       TEXT NOT NULL,
        payload_size    INTEGER NOT NULL,
        accepted        BOOLEAN NOT NULL,
        reason          TEXT,
        dataset_id      TEXT REFERENCES datasets(id),
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX webhook_idem ON webhook_deliveries(org_id, idempotency_key);
      CREATE INDEX webhook_org_time ON webhook_deliveries(org_id, created_at DESC);
    `,
  },
  {
    id: 9,
    name: "integration gateway: api anahtarlari ve olay akisi",
    sql: `
      -- Makine-makine erisim icin API anahtari (portal -> ABYS).
      -- Anahtarin kendisi HASH'lenerek saklanir; duz metin yalnizca uretimde
      -- bir kez gosterilir (parola gibi).
      CREATE TABLE api_keys (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        name        TEXT NOT NULL,
        key_hash    TEXT NOT NULL,
        key_prefix  TEXT NOT NULL,          -- gosterim icin ilk 8 karakter
        scopes      TEXT[] NOT NULL,        -- events:write | read:advisors | read:all
        last_used_at TIMESTAMPTZ,
        revoked_at  TIMESTAMPTZ,
        created_by  TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX api_keys_org ON api_keys(org_id) WHERE revoked_at IS NULL;
      CREATE UNIQUE INDEX api_keys_hash ON api_keys(key_hash);

      -- Portal olaylari. Ham olay KORUNUR (veri soyu); metrikler bundan
      -- deterministik olarak turetilir.
      CREATE TABLE integration_events (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        event_type    TEXT NOT NULL,        -- lead.updated, call.completed, session.started...
        actor_ref     TEXT,                 -- danisman kimligi (portal id'si)
        subject_ref   TEXT,                 -- lead/customer/sale id'si
        occurred_at   TIMESTAMPTZ NOT NULL, -- portalin bildirdigi zaman
        received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        payload       JSONB NOT NULL,
        source        TEXT NOT NULL,        -- portal adi
        batch_id      TEXT,                 -- toplu gonderim izi
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX events_org_time ON integration_events(org_id, occurred_at DESC);
      CREATE INDEX events_org_actor ON integration_events(org_id, actor_ref, occurred_at DESC);
      CREATE INDEX events_org_type ON integration_events(org_id, event_type, occurred_at DESC);
      -- Idempotency: ayni olay iki kez islenmez
      CREATE UNIQUE INDEX events_dedup ON integration_events(org_id, source, id);
    `,
  },
  {
    id: 10,
    name: "kok neden zinciri: neden-sonuc baglantilari",
    sql: `
      -- Korelasyon asla kanitlanmis nedensellik olarak sunulmaz; varsayilan
      -- durum 'observed_correlation'dir ve yalnizca insan onayiyla ilerler.
      CREATE TABLE causal_links (
        id              TEXT PRIMARY KEY,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        case_id         TEXT NOT NULL REFERENCES decision_cases(id),
        from_label      TEXT NOT NULL,
        to_label        TEXT NOT NULL,
        relation_status TEXT NOT NULL DEFAULT 'observed_correlation', -- observed_correlation|inferred|expert_confirmed|data_confirmed|disputed
        confidence      INTEGER NOT NULL,
        note            TEXT,
        created_by      TEXT NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX causal_links_org_case ON causal_links(org_id, case_id);
    `,
  },
  {
    id: 11,
    name: "kpi kayit defteri: kpi tanimlari ve esikleri",
    sql: `
      -- KPI sozluk kaydi: her metrigin sahibi, formulu ve alarm esikleri.
      -- Esik karsilastirmasi dilbilim modeline birakilmaz, kodda yapilir
      -- (bkz. evaluateAgainstThresholds).
      CREATE TABLE kpi_definitions (
        id                 TEXT PRIMARY KEY,
        org_id             TEXT NOT NULL REFERENCES organizations(id),
        name               TEXT NOT NULL,
        description        TEXT,
        unit               TEXT,
        formula_text       TEXT,
        owner              TEXT,
        department         TEXT,
        target             NUMERIC,
        warn_threshold     NUMERIC,
        critical_threshold NUMERIC,
        update_frequency   TEXT,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX kpi_definitions_org ON kpi_definitions(org_id);
      CREATE UNIQUE INDEX kpi_definitions_org_name ON kpi_definitions(org_id, name);
    `,
  },
  {
    id: 12,
    name: "karar durumlari: yasam dongusu alanlari",
    sql: `
      -- Karar tek adimda 'approved' olmakla kalmaz; onay/yurutme/sonuc
      -- inceleme dongusunden gecer. Varsayilan 'approved' ile mevcut
      -- davranis (POST /api/decisions) bozulmaz.
      ALTER TABLE decision_records ADD COLUMN state TEXT NOT NULL DEFAULT 'approved';
      ALTER TABLE decision_records ADD COLUMN review_date TIMESTAMPTZ;
      ALTER TABLE decision_records ADD COLUMN expected_outcome TEXT;
      ALTER TABLE decision_records ADD COLUMN risks_of_acting TEXT;
      ALTER TABLE decision_records ADD COLUMN risks_of_not_acting TEXT;
    `,
  },
  {
    id: 13,
    name: "denetim gunlugu: kurcalamaya-karsi hash zinciri",
    sql: `
      -- Zincir alanlari eski satirlarda NULL kalir (zincir-oncesi kayit
      -- sayilir, bkz. verifyAuditChain). Yeni yazimlar prev_hash'i ayni
      -- organizasyonun son kaydindan alir, entry_hash sha256 ile hesaplanir.
      ALTER TABLE audit_events ADD COLUMN prev_hash TEXT;
      ALTER TABLE audit_events ADD COLUMN entry_hash TEXT;
    `,
  },
  {
    id: 14,
    name: "entegrasyon olaylari: kimlik modeli duzeltmesi",
    sql: `
      -- Eski semada portalin gonderdigi id dogrudan PK'ydi; iki FARKLI kurumun
      -- portali ayni harici id'yi (orn. "evt_1001") gonderirse ikincisi
      -- reddediliyordu. Artik dahili id sunucuda uretilir, portal kimligi
      -- external_event_id'de tutulur ve tekillik (org_id, source,
      -- external_event_id) uzerinden saglanir. NULL degerler standart SQL
      -- benzersizlik semantiginde birbirine esit sayilmadigindan, portal id
      -- gondermeyen olaylar dogal olarak tekillik kontrolunden muaf kalir.
      ALTER TABLE integration_events ADD COLUMN external_event_id TEXT;
      UPDATE integration_events SET external_event_id = id;
      DROP INDEX events_dedup;
      CREATE UNIQUE INDEX events_dedup ON integration_events(org_id, source, external_event_id);
    `,
  },
  {
    id: 15,
    name: "entegrasyon olaylari: sozlesme sertlestirme (session_ref, schema_version)",
    sql: `
      -- Portal, olaylari bir oturuma (session.started/ended disinda da) baglamak
      -- icin isteğe bagli session_ref gonderebilir; schema_version ileride
      -- sozlesme degisirse geriye donuk uyumlulugu ayirt etmek icindir.
      ALTER TABLE integration_events ADD COLUMN session_ref TEXT;
      ALTER TABLE integration_events ADD COLUMN schema_version TEXT;
    `,
  },
  {
    id: 16,
    name: "tais tesis yonetimi demo: kurum kodu + Bitrix24-esleme varliklari",
    sql: `
      -- Idempotent seed kontrolu icin kurum kodu (yalnizca kod atanan kurumlarda
      -- tekillik zorunlu; mevcut demo kurumu kod'suz kalmaya devam eder).
      ALTER TABLE organizations ADD COLUMN code TEXT;
      CREATE UNIQUE INDEX organizations_code ON organizations(code) WHERE code IS NOT NULL;

      -- Asagidaki tais_* tablolari TAIS IKF MMC demosunun Bitrix24 nesnelerine
      -- eslenecek is varliklarini tutar (Company/Deal/Task/Activity/User/
      -- Department/Smart Process). Tumu org-farkindalikli.
      CREATE TABLE tais_customers (
        id                 TEXT PRIMARY KEY,
        org_id             TEXT NOT NULL REFERENCES organizations(id),
        name               TEXT NOT NULL,
        district           TEXT NOT NULL,
        bitrix_company_id  TEXT,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_customers_org ON tais_customers(org_id);

      CREATE TABLE tais_locations (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        customer_id TEXT NOT NULL REFERENCES tais_customers(id),
        name        TEXT NOT NULL,
        district    TEXT NOT NULL,
        category    TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_locations_org ON tais_locations(org_id);
      CREATE INDEX tais_locations_customer ON tais_locations(customer_id);

      CREATE TABLE tais_contracts (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        customer_id  TEXT NOT NULL REFERENCES tais_customers(id),
        category     TEXT NOT NULL,
        status       TEXT NOT NULL DEFAULT 'active',
        value_azn    NUMERIC NOT NULL,
        start_date   TIMESTAMPTZ NOT NULL,
        renewal_date TIMESTAMPTZ NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_contracts_org ON tais_contracts(org_id);
      CREATE INDEX tais_contracts_customer ON tais_contracts(customer_id);
      CREATE INDEX tais_contracts_renewal ON tais_contracts(org_id, renewal_date);

      CREATE TABLE tais_teams (
        id         TEXT PRIMARY KEY,
        org_id     TEXT NOT NULL REFERENCES organizations(id),
        name       TEXT NOT NULL,
        category   TEXT NOT NULL,
        capacity   INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_teams_org ON tais_teams(org_id);

      CREATE TABLE tais_employees (
        id         TEXT PRIMARY KEY,
        org_id     TEXT NOT NULL REFERENCES organizations(id),
        team_id    TEXT NOT NULL REFERENCES tais_teams(id),
        name       TEXT NOT NULL,
        role       TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_employees_org ON tais_employees(org_id);
      CREATE INDEX tais_employees_team ON tais_employees(team_id);

      -- employee_id NULL = sahipsiz gorev (senaryonun bir parcasi, bkz. seed.ts)
      CREATE TABLE tais_tasks (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        category     TEXT NOT NULL,
        team_id      TEXT NOT NULL REFERENCES tais_teams(id),
        location_id  TEXT NOT NULL REFERENCES tais_locations(id),
        customer_id  TEXT NOT NULL REFERENCES tais_customers(id),
        employee_id  TEXT REFERENCES tais_employees(id),
        title        TEXT NOT NULL,
        status       TEXT NOT NULL DEFAULT 'open',
        due_at       TIMESTAMPTZ NOT NULL,
        completed_at TIMESTAMPTZ,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_tasks_org ON tais_tasks(org_id);
      CREATE INDEX tais_tasks_team ON tais_tasks(team_id, status);
      CREATE INDEX tais_tasks_due ON tais_tasks(org_id, status, due_at);

      CREATE TABLE tais_leads (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        customer_id TEXT REFERENCES tais_customers(id),
        name        TEXT NOT NULL,
        category    TEXT NOT NULL,
        stage       TEXT NOT NULL DEFAULT 'new',
        source      TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_leads_org ON tais_leads(org_id);

      CREATE TABLE tais_deals (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        customer_id TEXT NOT NULL REFERENCES tais_customers(id),
        category    TEXT NOT NULL,
        stage       TEXT NOT NULL DEFAULT 'prospecting',
        value_azn   NUMERIC NOT NULL,
        updated_at  TIMESTAMPTZ NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_deals_org ON tais_deals(org_id);
      CREATE INDEX tais_deals_customer ON tais_deals(customer_id);

      CREATE TABLE tais_activities (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        customer_id TEXT NOT NULL REFERENCES tais_customers(id),
        deal_id     TEXT REFERENCES tais_deals(id),
        type        TEXT NOT NULL,
        subject     TEXT NOT NULL,
        occurred_at TIMESTAMPTZ NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_activities_org ON tais_activities(org_id);
      CREATE INDEX tais_activities_customer ON tais_activities(customer_id, occurred_at DESC);

      CREATE TABLE tais_service_requests (
        id              TEXT PRIMARY KEY,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        customer_id     TEXT NOT NULL REFERENCES tais_customers(id),
        location_id     TEXT NOT NULL REFERENCES tais_locations(id),
        category        TEXT NOT NULL,
        status          TEXT NOT NULL DEFAULT 'open',
        matched_task_id TEXT REFERENCES tais_tasks(id),
        opened_at       TIMESTAMPTZ NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_requests_org ON tais_service_requests(org_id, status);

      CREATE TABLE tais_complaints (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        customer_id TEXT NOT NULL REFERENCES tais_customers(id),
        location_id TEXT NOT NULL REFERENCES tais_locations(id),
        category    TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'open',
        opened_at   TIMESTAMPTZ NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_complaints_org ON tais_complaints(org_id, customer_id);

      CREATE TABLE tais_quality_issues (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        location_id TEXT NOT NULL REFERENCES tais_locations(id),
        category    TEXT NOT NULL,
        status      TEXT NOT NULL DEFAULT 'open',
        opened_at   TIMESTAMPTZ NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX tais_quality_org ON tais_quality_issues(org_id);
    `,
  },
  {
    id: 17,
    name: "aksiyonlar: bagli risk referansi (karar-risk-aksiyon kanit zinciri)",
    sql: `
      -- Aksiyonun hangi risk kaydina dayandigini izler (orn. TAIS demo risk
      -- motorunun urettigi TaisRisk.id). FK DEGIL: riskler ayri, kalici bir
      -- tabloda tutulmuyor, ilgili veri anlik goruntusunden deterministik
      -- olarak hesaplaniyor (bkz. src/lib/demo/tais/risks.ts). Bu alan
      -- yalnizca izlenebilirlik/kanit zinciri icin serbest metin referanstir.
      ALTER TABLE actions ADD COLUMN related_risk_id TEXT;
    `,
  },
  {
    id: 18,
    name: "organizasyon hiyerarsisi (grup/sirket/sube) ve ulke/para birimi",
    approvalEnv: "ABYS_MIGRATION_18_APPROVED",
    sql: `
      -- Holding -> şirket -> şube ağacı. Eski kayıtlar 'company' olarak kalır.
      -- country ISO-3166-1 alpha-2 (ör. TR), currency ISO-4217 (ör. TRY).
      ALTER TABLE organizations ADD COLUMN parent_id TEXT REFERENCES organizations(id);
      ALTER TABLE organizations ADD COLUMN kind TEXT NOT NULL DEFAULT 'company';
      ALTER TABLE organizations ADD COLUMN country TEXT;
      ALTER TABLE organizations ADD COLUMN currency TEXT NOT NULL DEFAULT 'TRY';
      CREATE INDEX organizations_parent ON organizations(parent_id);
    `,
  },
  {
    id: 19,
    name: "veri kalitesi: karantina (kaynak, varlik, gerekce, ham satir)",
    sql: `
      -- Entegrasyonlarda eşleştirilemeyen/geçersiz satırlar burada tutulur;
      -- sessizce atılmaz veya tüm senkronu düşürmez. payload sır içermemeli.
      CREATE TABLE data_quality_issues (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        source      TEXT NOT NULL,
        entity      TEXT NOT NULL,
        source_ref  TEXT,
        reason      TEXT NOT NULL,
        payload     JSONB,
        status      TEXT NOT NULL DEFAULT 'pending', -- pending|resolved|discarded
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ,
        resolved_by TEXT
      );
      CREATE INDEX dq_org_status ON data_quality_issues(org_id, status, created_at DESC);
    `,
  },
  {
    id: 20,
    name: "konnektor SDK: konfigurasyon, senkron calistirmalari ve kanonik kayitlar",
    sql: `
      -- Kimlik bilgileri BURADA TUTULMAZ: config yalnızca ortam değişkeni
      -- adını (secretEnvVar) taşır. Kanonik kayıtlar sağlayıcıdan bağımsızdır
      -- ve (org, config, entity, external_id) üzerinden idempotent yazılır.
      CREATE TABLE connector_configs (
        id           TEXT PRIMARY KEY,
        org_id       TEXT NOT NULL REFERENCES organizations(id),
        connector_id TEXT NOT NULL,
        name         TEXT NOT NULL,
        config       JSONB NOT NULL,
        enabled      BOOLEAN NOT NULL DEFAULT true,
        created_by   TEXT NOT NULL,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX connector_configs_org ON connector_configs(org_id, connector_id);

      CREATE TABLE connector_sync_runs (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        config_id     TEXT NOT NULL REFERENCES connector_configs(id),
        status        TEXT NOT NULL, -- running|success|failed
        started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at   TIMESTAMPTZ,
        pages         INTEGER NOT NULL DEFAULT 0,
        read_count    INTEGER NOT NULL DEFAULT 0,
        written_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        checkpoint    TEXT,
        error         TEXT,
        warnings      JSONB
      );
      CREATE INDEX connector_runs_config ON connector_sync_runs(org_id, config_id, started_at DESC);

      CREATE TABLE connector_records (
        id                TEXT PRIMARY KEY,
        org_id            TEXT NOT NULL REFERENCES organizations(id),
        config_id         TEXT NOT NULL REFERENCES connector_configs(id),
        entity            TEXT NOT NULL,
        external_id       TEXT NOT NULL,
        data              JSONB NOT NULL,
        source_updated_at TIMESTAMPTZ,
        synced_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX connector_records_identity
        ON connector_records(org_id, config_id, entity, external_id);
      CREATE INDEX connector_records_org_entity ON connector_records(org_id, entity, synced_at DESC);
    `,
  },
  {
    id: 21,
    name: "is baglami: onayli profil, kpi kaynagi ve aktivasyon surumu",
    sql: `
      -- Keşif önerisinin yönetici tarafından onaylanmış sürümleri. snapshot,
      -- sınıflandırma kanıtlarını ve o anda gözlenen kanonik alan şemasını taşır;
      -- böylece sonraki veri değişimleri geçmiş kararları sessizce yeniden yazmaz.
      CREATE TABLE business_profiles (
        id                    TEXT PRIMARY KEY,
        org_id                TEXT NOT NULL REFERENCES organizations(id),
        version               INTEGER NOT NULL,
        status                TEXT NOT NULL DEFAULT 'confirmed',
        industry_pack_id      TEXT NOT NULL,
        industry_pack_version INTEGER NOT NULL,
        subsector_id          TEXT,
        confidence            INTEGER NOT NULL,
        source_fingerprint    TEXT NOT NULL,
        snapshot              JSONB NOT NULL,
        created_by            TEXT NOT NULL,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, version)
      );
      CREATE INDEX business_profiles_org_time
        ON business_profiles(org_id, created_at DESC);

      -- KPI tanımının kaynağı görünür olmalı: elle yazılmış bir tanımın sektör
      -- paketi aktivasyonuyla sessizce ezilmesini engellemek için ayrı alanlar.
      ALTER TABLE kpi_definitions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
      ALTER TABLE kpi_definitions ADD COLUMN source_ref TEXT;
      CREATE INDEX kpi_definitions_org_source
        ON kpi_definitions(org_id, source, source_ref);
    `,
  },
  {
    id: 22,
    name: "konnektor: kanonik sozlesme reddi, kaynak sema ve esleme onerileri",
    sql: `
      -- Kaynak şeması yalnızca alan yolları ve JSON tiplerini taşır; kaynak
      -- değerleri veya kimlik bilgileri bu kolonlara yazılmaz. Reddedilen
      -- kayıtlar sessizce kaybolmaz; data_quality_issues ile çalıştırmaya bağlanır.
      ALTER TABLE connector_sync_runs ADD COLUMN rejected_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE connector_sync_runs ADD COLUMN source_schema JSONB;
      ALTER TABLE connector_sync_runs ADD COLUMN mapping_suggestions JSONB;

      ALTER TABLE data_quality_issues ADD COLUMN code TEXT;
      ALTER TABLE data_quality_issues ADD COLUMN connector_run_id TEXT REFERENCES connector_sync_runs(id);
      CREATE INDEX dq_connector_run
        ON data_quality_issues(org_id, connector_run_id, created_at DESC);
    `,
  },
  {
    id: 23,
    name: "varlik kimligi: kaynaklar arasi deterministik kanonik baglantilar",
    sql: `
      -- Kaynak kaydı silinmez; kimlik çözümlemesi ayrı, yeniden üretilebilir bir
      -- projeksiyondur. Yalnızca güçlü eşleşmeler (e-posta/SKU) kaynaklar arası
      -- birleşir. Ham e-posta veya SKU bu tabloya yazılmaz; yalnızca hash kimliği.
      CREATE TABLE canonical_entity_links (
        id                  TEXT PRIMARY KEY,
        org_id              TEXT NOT NULL REFERENCES organizations(id),
        canonical_entity_id TEXT NOT NULL,
        entity              TEXT NOT NULL,
        source_config_id    TEXT NOT NULL REFERENCES connector_configs(id),
        source_external_id  TEXT NOT NULL,
        match_strategy      TEXT NOT NULL,
        match_confidence    INTEGER NOT NULL CHECK (match_confidence BETWEEN 0 AND 100),
        resolved_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, source_config_id, entity, source_external_id)
      );
      CREATE INDEX canonical_entity_links_identity
        ON canonical_entity_links(org_id, entity, canonical_entity_id);
      CREATE INDEX canonical_entity_links_source
        ON canonical_entity_links(org_id, source_config_id, entity, source_external_id);
    `,
  },
  {
    id: 24,
    name: "konnektor: zamanlanmis senkron, tetikleyici ve due indeksi",
    sql: `
      ALTER TABLE connector_configs
        ADD COLUMN schedule_interval_minutes INTEGER
          CHECK (schedule_interval_minutes IS NULL OR schedule_interval_minutes BETWEEN 5 AND 525600);
      ALTER TABLE connector_configs ADD COLUMN next_run_at TIMESTAMPTZ;
      ALTER TABLE connector_configs ADD COLUMN last_scheduled_at TIMESTAMPTZ;
      CREATE INDEX connector_configs_due
        ON connector_configs(next_run_at)
        WHERE enabled = true AND schedule_interval_minutes IS NOT NULL;

      -- Bir çalıştırmanın manuel mi yoksa zamanlayıcı tarafından mı başlatıldığı
      -- gözlemlenebilirlik için ayrı tutulur; eski kayıtlar manuel kabul edilir.
      ALTER TABLE connector_sync_runs ADD COLUMN trigger TEXT NOT NULL DEFAULT 'manual';
      CREATE INDEX connector_runs_trigger
        ON connector_sync_runs(org_id, trigger, started_at DESC);
    `,
  },
  {
    id: 25,
    name: "karar defteri: sayisal beklenen ve gerceklesen ekonomik etki",
    sql: `
      -- Ekonomik etki yalnızca açık para birimi ve kanıtla sayısallaştırılır.
      -- Farklı para birimleri asla sessizce toplanmaz; mutabakat aynı para
      -- birimindeki beklenen/gerçekleşen çiftler üzerinden hesaplanır.
      ALTER TABLE decision_records ADD COLUMN expected_value NUMERIC;
      ALTER TABLE decision_records ADD COLUMN expected_value_low NUMERIC;
      ALTER TABLE decision_records ADD COLUMN expected_value_high NUMERIC;
      ALTER TABLE decision_records ADD COLUMN value_currency TEXT;
      ALTER TABLE decision_records ADD COLUMN value_basis TEXT;
      ALTER TABLE decision_records ADD COLUMN value_assumptions JSONB;
      ALTER TABLE decision_records ADD CONSTRAINT decision_expected_value_range CHECK (
        expected_value IS NULL OR (
          (expected_value_low IS NULL OR expected_value_low <= expected_value) AND
          (expected_value_high IS NULL OR expected_value_high >= expected_value)
        )
      );
      ALTER TABLE decision_records ADD CONSTRAINT decision_expected_currency CHECK (
        expected_value IS NULL OR value_currency ~ '^[A-Z]{3}$'
      );

      ALTER TABLE outcomes ADD COLUMN actual_value NUMERIC;
      ALTER TABLE outcomes ADD COLUMN value_currency TEXT;
      ALTER TABLE outcomes ADD COLUMN measurement_start TIMESTAMPTZ;
      ALTER TABLE outcomes ADD COLUMN measurement_end TIMESTAMPTZ;
      ALTER TABLE outcomes ADD COLUMN evidence TEXT;
      ALTER TABLE outcomes ADD CONSTRAINT outcome_actual_currency CHECK (
        actual_value IS NULL OR value_currency ~ '^[A-Z]{3}$'
      );
      ALTER TABLE outcomes ADD CONSTRAINT outcome_measurement_window CHECK (
        measurement_start IS NULL OR measurement_end IS NULL OR measurement_end >= measurement_start
      );
    `,
  },
  {
    id: 26,
    name: "kanonik altin kayit: kaynak guven sirasi",
    sql: `
      -- Altın kayıt, kaynak kayıtlarının üzerine yazılan ikinci bir gerçek
      -- değildir; alan bazında yeniden üretilebilir bir seçimdir. Düşük sayı
      -- daha yüksek güveni ifade eder. Politika yoksa kaynak güncellik sırası
      -- deterministik bir sonraki kuraldır.
      CREATE TABLE canonical_survivorship_policies (
        org_id           TEXT NOT NULL REFERENCES organizations(id),
        entity           TEXT NOT NULL,
        source_config_id TEXT NOT NULL REFERENCES connector_configs(id),
        priority         INTEGER NOT NULL CHECK (priority BETWEEN 1 AND 1000),
        updated_by       TEXT NOT NULL,
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (org_id, entity, source_config_id)
      );
      CREATE INDEX canonical_survivorship_policy_order
        ON canonical_survivorship_policies(org_id, entity, priority, source_config_id);
    `,
  },
  {
    id: 27,
    name: "dijital ikiz: kaynak kayit gecmisi",
    sql: `
      -- Kaynak kayıtları güncellenirken önceki gözlem kaybolmaz. Geçmiş satırı,
      -- ABYS'nin kaydı gördüğü zamanı (captured_at) ve o sırada geçerli
      -- kanonik kimliği taşır. Yalnızca içerik veya kimlik değiştiğinde satır
      -- eklenir; aynı senkronun tekrarı geçmişi şişirmez.
      CREATE TABLE connector_record_history (
        id                  TEXT PRIMARY KEY,
        org_id              TEXT NOT NULL REFERENCES organizations(id),
        config_id           TEXT NOT NULL REFERENCES connector_configs(id),
        entity              TEXT NOT NULL,
        external_id         TEXT NOT NULL,
        canonical_entity_id TEXT NOT NULL,
        data                JSONB NOT NULL,
        source_updated_at   TIMESTAMPTZ,
        captured_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX connector_history_source
        ON connector_record_history(org_id, config_id, entity, external_id, captured_at DESC);
      CREATE INDEX connector_history_canonical
        ON connector_record_history(org_id, canonical_entity_id, captured_at DESC);
    `,
  },
  {
    id: 28,
    name: "konnektor eslemesi: onayli ve surumlu konfigurasyon gecmisi",
    sql: `
      -- Eşleme değişikliği mevcut konfigürasyonun üzerine sessizce yazılmaz.
      -- Her onaylı değişiklik append-only bir sürüm bırakır; böylece hangi
      -- alanın hangi kaynak şemaya göre, kim tarafından onaylandığı izlenir.
      ALTER TABLE connector_configs
        ADD COLUMN config_version INTEGER NOT NULL DEFAULT 1
          CHECK (config_version > 0);

      CREATE TABLE connector_config_versions (
        id                    TEXT PRIMARY KEY,
        org_id                TEXT NOT NULL REFERENCES organizations(id),
        config_id             TEXT NOT NULL REFERENCES connector_configs(id),
        version               INTEGER NOT NULL CHECK (version > 0),
        config                JSONB NOT NULL,
        change_summary        TEXT NOT NULL,
        source_run_id         TEXT REFERENCES connector_sync_runs(id),
        approved_suggestions  JSONB NOT NULL DEFAULT '[]',
        created_by            TEXT NOT NULL,
        created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, config_id, version)
      );
      CREATE INDEX connector_config_versions_time
        ON connector_config_versions(org_id, config_id, version DESC);

      -- Migration öncesindeki mevcut konfigürasyon da kaybolmadan 1. sürüm
      -- olarak arşivlenir. Backfill kimliği deterministiktir.
      INSERT INTO connector_config_versions
        (id, org_id, config_id, version, config, change_summary, created_by, created_at)
      SELECT md5(org_id || ':' || id), org_id, id, 1, config,
             'Mevcut konfigürasyon migration sırasında arşivlendi.', created_by, created_at
        FROM connector_configs
       ON CONFLICT (org_id, config_id, version) DO NOTHING;
    `,
  },
  {
    id: 29,
    name: "konnektor esleme surumleri: append-only korumasi",
    sql: `
      -- Onaylı eşleme snapshot'ları değiştirilemez veya silinemez. Repository
      -- yolu zaten yalnızca INSERT yapar; bu trigger doğrudan SQL hatasına karşı
      -- savunma derinliği sağlar.
      CREATE OR REPLACE FUNCTION prevent_connector_config_version_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'connector_config_versions append-only: UPDATE/DELETE yasak';
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER connector_config_versions_append_only
        BEFORE UPDATE OR DELETE ON connector_config_versions
        FOR EACH ROW EXECUTE FUNCTION prevent_connector_config_version_mutation();
    `,
  },
  {
    id: 30,
    name: "aksiyon yonetisimi: degismez yurutme olaylari",
    sql: `
      -- Aksiyon durumları serbest metin olarak sessizce değiştirilmez. Her
      -- geçiş, aktörü ve gerekçe/ilerleme notuyla birlikte append-only bir
      -- olay bırakır. Aksiyonun mevcut durumu ile olay geçmişi birbirinden
      -- bağımsız iki gerçek değildir; repository ikisini tek transaction'da
      -- yazar. Karar durumu da yürütme geçişleriyle bağlantılıdır.
      CREATE TABLE action_events (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        action_id     TEXT NOT NULL REFERENCES actions(id),
        decision_id   TEXT NOT NULL REFERENCES decision_records(id),
        from_status   TEXT,
        to_status     TEXT NOT NULL,
        progress_note TEXT,
        actor_id      TEXT NOT NULL,
        actor_name    TEXT NOT NULL,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX action_events_action
        ON action_events(org_id, action_id, created_at DESC, id DESC);
      CREATE INDEX action_events_decision
        ON action_events(org_id, decision_id, created_at DESC);

      CREATE OR REPLACE FUNCTION prevent_action_event_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'action_events append-only: UPDATE/DELETE yasak';
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER action_events_append_only
        BEFORE UPDATE OR DELETE ON action_events
        FOR EACH ROW EXECUTE FUNCTION prevent_action_event_mutation();
    `,
  },
  {
    id: 31,
    name: "yurutme hazirligi: idempotent execution intent",
    sql: `
      -- Dış sistem çağrısı yapılmadan önce hazırlanan niyet kaydı. Aynı
      -- idempotency anahtarı ikinci kez aynı içerikle gelirse mevcut kayıt
      -- döner; farklı aksiyon/içerikle gelirse sessizce ezilmez.
      CREATE TABLE action_execution_intents (
        id                TEXT PRIMARY KEY,
        org_id            TEXT NOT NULL REFERENCES organizations(id),
        action_id         TEXT NOT NULL REFERENCES actions(id),
        decision_id       TEXT NOT NULL REFERENCES decision_records(id),
        idempotency_key   TEXT NOT NULL,
        mode              TEXT NOT NULL CHECK (mode IN ('manual', 'system')),
        target_system     TEXT,
        summary           TEXT NOT NULL,
        payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
        payload_hash      TEXT NOT NULL,
        status            TEXT NOT NULL DEFAULT 'prepared'
                            CHECK (status IN ('prepared', 'approved', 'cancelled')),
        prepared_by_id    TEXT NOT NULL,
        prepared_by_name  TEXT NOT NULL,
        approved_by_id    TEXT,
        approved_by_name  TEXT,
        approved_at       TIMESTAMPTZ,
        created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, idempotency_key)
      );
      CREATE INDEX action_execution_intents_action
        ON action_execution_intents(org_id, action_id, created_at DESC);
      CREATE INDEX action_execution_intents_status
        ON action_execution_intents(org_id, status, created_at DESC);
    `,
  },
  {
    id: 32,
    name: "guvenli yurutme: intent basina tek denetlenebilir adaptor denemesi",
    sql: `
      -- Onaylı niyetin dış adaptöre en fazla bir kez gönderilmesini sağlayan
      -- deneme kaydı. Aynı intent için ikinci eşzamanlı deneme unique index ile
      -- reddedilir; başarı/başarısızlık ve sağlayıcı referansı burada tutulur.
      CREATE TABLE action_execution_attempts (
        id                TEXT PRIMARY KEY,
        org_id            TEXT NOT NULL REFERENCES organizations(id),
        intent_id         TEXT NOT NULL REFERENCES action_execution_intents(id),
        action_id         TEXT NOT NULL REFERENCES actions(id),
        decision_id       TEXT NOT NULL REFERENCES decision_records(id),
        adapter_id        TEXT NOT NULL,
        target_system     TEXT NOT NULL,
        idempotency_key   TEXT NOT NULL,
        payload_hash      TEXT NOT NULL,
        status            TEXT NOT NULL DEFAULT 'in_progress'
                            CHECK (status IN ('in_progress', 'succeeded', 'failed')),
        response_status   INTEGER,
        response_reference TEXT,
        error_code        TEXT,
        error_message     TEXT,
        actor_id          TEXT NOT NULL,
        actor_name        TEXT NOT NULL,
        started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at       TIMESTAMPTZ,
        UNIQUE (org_id, intent_id)
      );
      CREATE INDEX action_execution_attempts_action
        ON action_execution_attempts(org_id, action_id, started_at DESC);
      CREATE INDEX action_execution_attempts_status
        ON action_execution_attempts(org_id, status, started_at DESC);
    `,
  },
  {
    id: 33,
    name: "karar kaniti: sinyal-vaka arasinda acik ve denetlenebilir bag",
    sql: `
      -- Bir sinyal vaka kanıtı sayılacaksa bunun açık bir bağı olmalıdır.
      -- Benzer başlık/sektör gibi zayıf sezgilerle otomatik eşleme yapılmaz.
      CREATE TABLE decision_case_signals (
        id             TEXT PRIMARY KEY,
        org_id         TEXT NOT NULL REFERENCES organizations(id),
        case_id        TEXT NOT NULL REFERENCES decision_cases(id),
        signal_id      TEXT NOT NULL REFERENCES signals(id),
        link_reason    TEXT NOT NULL,
        linked_by_id   TEXT NOT NULL,
        linked_by_name TEXT NOT NULL,
        created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, case_id, signal_id)
      );
      CREATE INDEX decision_case_signals_case
        ON decision_case_signals(org_id, case_id, created_at DESC);
      CREATE INDEX decision_case_signals_signal
        ON decision_case_signals(org_id, signal_id);
    `,
  },
  {
    id: 34,
    name: "nedensel kanit ust verisi: yontem, orneklem, veri kalitesi, belirsizlik",
    sql: `
      -- Kanıt seviyesi yalnızca ilişki durumundan değil; çalışma yöntemi,
      -- örneklem büyüklüğü, veri kalitesi ve belirsizlikten birlikte türetilir
      -- (bkz. src/lib/causal-evidence.ts). Bağlantı oluşturulurken bu üst veri
      -- isteğe bağlı kaydedilir; yoksa değerlendirme temkinli kalır.
      ALTER TABLE causal_links
        ADD COLUMN IF NOT EXISTS method TEXT,
        ADD COLUMN IF NOT EXISTS sample_size INTEGER
          CHECK (sample_size IS NULL OR (sample_size >= 0 AND sample_size <= 100000000)),
        ADD COLUMN IF NOT EXISTS data_quality TEXT
          CHECK (data_quality IS NULL OR data_quality IN ('high', 'medium', 'low')),
        ADD COLUMN IF NOT EXISTS uncertainty TEXT
          CHECK (uncertainty IS NULL OR uncertainty IN ('low', 'medium', 'high'));
    `,
  },
  {
    id: 35,
    name: "tahmin anlik goruntusu: gerceklesen degerle karsilastirma",
    sql: `
      -- Bir tahmin uretildigi andaki ilk adımı (P10/P50/P90) saklar. Sonraki
      -- KPI gözlemi geldiğinde bu anlık görüntü gerçek değerle karşılaştırılır;
      -- böylece "tahmin ettik, ölçtük" döngüsü uydurma metrik olmadan kurulur.
      CREATE TABLE forecast_snapshots (
        id               TEXT PRIMARY KEY,
        org_id           TEXT NOT NULL REFERENCES organizations(id),
        label            TEXT NOT NULL,
        model            TEXT NOT NULL,
        evidence         TEXT NOT NULL,
        horizon          INTEGER NOT NULL CHECK (horizon BETWEEN 1 AND 12),
        series_points    INTEGER NOT NULL CHECK (series_points >= 6),
        p10              DOUBLE PRECISION NOT NULL,
        p50              DOUBLE PRECISION NOT NULL,
        p90              DOUBLE PRECISION NOT NULL,
        last_observed_at TIMESTAMPTZ NOT NULL,
        created_by       TEXT NOT NULL,
        created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX forecast_snapshots_org_label
        ON forecast_snapshots(org_id, label, created_at DESC);
    `,
  },
  {
    id: 36,
    name: "oturum cihazi ve son gorulme",
    sql: `
      -- Oturum sahibi kendi cihazlarını ayırt edebilsin ve son kullanım
      -- zamanını görebilsin. User-Agent yalnızca sahibine döner; IP gibi ek
      -- kişisel veri saklanmaz. Eski satırlar başlangıç değeriyle doldurulur.
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
      ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent TEXT;
    `,
  },
  {
    id: 37,
    name: "KPI tabanli sonuc olcumu: dogrulanmis kanit zinciri",
    sql: `
      -- Gerçekleşen sonucu insan beyanından ayırır: aynı KPI'nın eylem
      -- öncesi ve sonrası gerçek gözlemleri, veri seti kökeni ve yöntemle
      -- birlikte saklanır. Karar başına tek doğrulanmış ölçüm yazılabilir;
      -- böylece ledger'da mükerrer/çelişkili kanıt oluşmaz.
      CREATE TABLE decision_kpi_measurements (
        id                TEXT PRIMARY KEY,
        org_id            TEXT NOT NULL REFERENCES organizations(id),
        decision_id       TEXT NOT NULL REFERENCES decision_records(id),
        outcome_id        TEXT NOT NULL REFERENCES outcomes(id),
        kpi_label         TEXT NOT NULL,
        direction         TEXT NOT NULL CHECK (direction IN ('lower_is_better', 'higher_is_better')),
        before_value      NUMERIC NOT NULL,
        before_at         TIMESTAMPTZ NOT NULL,
        before_dataset_id TEXT NOT NULL REFERENCES datasets(id),
        before_source     TEXT,
        after_value       NUMERIC NOT NULL,
        after_at          TIMESTAMPTZ NOT NULL,
        after_dataset_id  TEXT NOT NULL REFERENCES datasets(id),
        after_source      TEXT,
        delta             NUMERIC NOT NULL,
        pct_change        NUMERIC,
        result            TEXT NOT NULL CHECK (result IN ('improved', 'unchanged', 'worsened')),
        baseline_cutoff   TIMESTAMPTZ NOT NULL,
        measurement_at    TIMESTAMPTZ NOT NULL,
        method            TEXT NOT NULL,
        provenance        JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX decision_kpi_measurement_once
        ON decision_kpi_measurements(org_id, decision_id);
      CREATE UNIQUE INDEX decision_kpi_measurement_outcome
        ON decision_kpi_measurements(org_id, outcome_id);
      CREATE INDEX decision_kpi_measurement_org
        ON decision_kpi_measurements(org_id, created_at DESC);
    `,
  },
  {
    id: 38,
    name: "KPI tanim snapshot'i ve insan onayi provenance'i",
    sql: `
      -- Gözlem, hangi KPI tanımının hangi formül/birim/kaynak sürümüyle
      -- üretildiğini taşır. Eski satırlar NULL kalır; bilinmeyen sürüm
      -- tahminle doldurulmaz ve bu gözlemler doğrulanmış ölçümde kullanılmaz.
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS definition_id TEXT;
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS definition_hash TEXT;
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS definition_version TEXT;
      CREATE INDEX IF NOT EXISTS kpi_values_definition_provenance
        ON kpi_values(org_id, label, definition_hash);

      -- Ölçüm anındaki tanımın değiştirilemez tam snapshot'ı.
      ALTER TABLE decision_kpi_measurements
        ADD COLUMN IF NOT EXISTS definition_snapshot JSONB;
      ALTER TABLE decision_kpi_measurements
        ADD COLUMN IF NOT EXISTS definition_hash TEXT;
      ALTER TABLE decision_kpi_measurements
        ADD COLUMN IF NOT EXISTS definition_version TEXT;

      CREATE OR REPLACE FUNCTION prevent_decision_kpi_measurement_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'decision_kpi_measurements append-only: UPDATE/DELETE yasak';
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER decision_kpi_measurements_append_only
        BEFORE UPDATE OR DELETE ON decision_kpi_measurements
        FOR EACH ROW EXECUTE FUNCTION prevent_decision_kpi_measurement_mutation();

      -- İnsan onayı: kim, hangi org, hangi rol/yetki, ne zaman, hangi audit
      -- kaydıyla. Eski satırlar NULL kalır ve doğrulanmış ölçümde kullanılmaz.
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS decided_by_id TEXT;
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS decided_role TEXT;
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS approval_permission TEXT;
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS approval_source TEXT
        CHECK (approval_source IS NULL OR approval_source IN ('human', 'system'));
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS approval_audit_id TEXT;
      CREATE INDEX IF NOT EXISTS decision_records_approval
        ON decision_records(org_id, approval_source, approved_at DESC);

      -- Onay provenance'ı bir kez yazıldıktan sonra sessizce değiştirilemez.
      -- NULL'dan doldurma (eski kayıt migrasyonu) serbesttir; dolu alan değişmez.
      CREATE OR REPLACE FUNCTION prevent_decision_approval_mutation()
      RETURNS trigger AS $$
      BEGIN
        IF OLD.decided_by_id IS NOT NULL AND (
          OLD.decided_by_id IS DISTINCT FROM NEW.decided_by_id OR
          OLD.decided_role IS DISTINCT FROM NEW.decided_role OR
          OLD.approval_permission IS DISTINCT FROM NEW.approval_permission OR
          OLD.approval_source IS DISTINCT FROM NEW.approval_source OR
          OLD.approved_at IS DISTINCT FROM NEW.approved_at OR
          OLD.approval_audit_id IS DISTINCT FROM NEW.approval_audit_id
        ) THEN
          RAISE EXCEPTION 'decision approval provenance immutable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER decision_approval_immutable
        BEFORE UPDATE ON decision_records
        FOR EACH ROW EXECUTE FUNCTION prevent_decision_approval_mutation();
    `,
  },
  {
    id: 39,
    name: "onay provenance'i: sistem kayitlarini da dondur",
    sql: `
      -- Migration 38 yalnızca decided_by_id doluysa donduruyordu. Sistem
      -- kayıtlarında decided_by_id NULL, approval_source='system' olabilir;
      -- bunların sonradan 'human' yapılması da engellenir. Legacy tamamen
      -- NULL satırlarda ilk doldurma serbest kalır.
      CREATE OR REPLACE FUNCTION prevent_decision_approval_mutation()
      RETURNS trigger AS $$
      BEGIN
        IF (OLD.decided_by_id IS NOT NULL OR OLD.approval_source IS NOT NULL) AND (
          OLD.decided_by_id IS DISTINCT FROM NEW.decided_by_id OR
          OLD.decided_role IS DISTINCT FROM NEW.decided_role OR
          OLD.approval_permission IS DISTINCT FROM NEW.approval_permission OR
          OLD.approval_source IS DISTINCT FROM NEW.approval_source OR
          OLD.approved_at IS DISTINCT FROM NEW.approved_at OR
          OLD.approval_audit_id IS DISTINCT FROM NEW.approval_audit_id
        ) THEN
          RAISE EXCEPTION 'decision approval provenance immutable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `,
  },
  {
    id: 40,
    name: "KPI gozlem kapsami: entity, dis kimlik ve donem",
    sql: `
      -- Aynı etiketli farklı varlık/kaynak/dönem gözlemleri tek seride
      -- birleşmemelidir. period GÖZLEM DÖNEMİDİR (ör. "2026-Q1"); tanımın
      -- update_frequency değeri raporlama sıklığıdır ve buraya yazılmaz.
      -- Eski satırlar NULL kalır; bilinmeyen kapsam/dönem tahminle
      -- doldurulmaz ve connector kaynaklı eski NULL kapsamlar analiz dışı kalır.
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS entity TEXT;
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE kpi_values ADD COLUMN IF NOT EXISTS period TEXT;
      CREATE INDEX IF NOT EXISTS kpi_values_series_identity
        ON kpi_values(org_id, label, dataset_id, entity, external_id, period, created_at DESC);
    `,
  },
  {
    id: 41,
    name: "KPI tanim yonetisimi: surum gecmisi ve insan onayi",
    sql: `
      ALTER TABLE kpi_definitions
        ADD COLUMN governance_state TEXT NOT NULL DEFAULT 'calculable'
          CHECK (governance_state IN ('discovered','mapped','calculable','validated','approved')),
        ADD COLUMN approved_revision INTEGER;
      CREATE TABLE kpi_definition_revisions (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        definition_id TEXT NOT NULL, revision INTEGER NOT NULL,
        snapshot JSONB NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, definition_id, revision)
      );
      CREATE INDEX kpi_definition_revisions_org ON kpi_definition_revisions(org_id, definition_id, revision DESC);
      -- Migration öncesi tanımların mevcut içeriği ilk, incelenebilir revision olarak arşivlenir.
      -- Bu kayıtlar otomatik onay anlamına gelmez; hepsi calculable durumunda kalır.
      INSERT INTO kpi_definition_revisions (id, org_id, definition_id, revision, snapshot, actor_id, actor_name)
      SELECT md5(org_id || ':' || id || ':migration-41'), org_id, id, 1, to_jsonb(kpi_definitions),
             'migration-41', 'Migration 41 baseline'
        FROM kpi_definitions
      ON CONFLICT (org_id, definition_id, revision) DO NOTHING;
      CREATE TABLE kpi_definition_approvals (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        definition_id TEXT NOT NULL, revision INTEGER NOT NULL, definition_hash TEXT NOT NULL,
        approved_by_id TEXT NOT NULL, approved_by_name TEXT NOT NULL, approved_role TEXT NOT NULL,
        permission TEXT NOT NULL CHECK (permission = 'approve_kpi_definition'),
        approved_at TIMESTAMPTZ NOT NULL DEFAULT now(), audit_event_id TEXT NOT NULL,
        UNIQUE (org_id, definition_id, revision)
      );
      CREATE INDEX kpi_definition_approvals_org ON kpi_definition_approvals(org_id, definition_id, approved_at DESC);
      CREATE OR REPLACE FUNCTION prevent_kpi_definition_history_mutation()
      RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'KPI definition history is append-only'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER kpi_definition_revisions_append_only BEFORE UPDATE OR DELETE ON kpi_definition_revisions
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE TRIGGER kpi_definition_approvals_append_only BEFORE UPDATE OR DELETE ON kpi_definition_approvals
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE OR REPLACE FUNCTION reset_kpi_definition_approval_on_change()
      RETURNS trigger AS $$
      BEGIN
        IF (to_jsonb(OLD) - 'governance_state' - 'approved_revision' - 'created_at') <>
           (to_jsonb(NEW) - 'governance_state' - 'approved_revision' - 'created_at') THEN
          NEW.governance_state := 'calculable';
          NEW.approved_revision := NULL;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER kpi_definition_approval_reset BEFORE UPDATE ON kpi_definitions
        FOR EACH ROW EXECUTE FUNCTION reset_kpi_definition_approval_on_change();
      CREATE OR REPLACE FUNCTION record_kpi_definition_revision()
      RETURNS trigger AS $$
      DECLARE next_revision INTEGER;
      BEGIN
        IF TG_OP = 'UPDATE' AND
          (to_jsonb(OLD) - 'governance_state' - 'approved_revision' - 'created_at') =
          (to_jsonb(NEW) - 'governance_state' - 'approved_revision' - 'created_at') THEN
          RETURN NEW;
        END IF;
        SELECT COALESCE(max(revision), 0) + 1 INTO next_revision
          FROM kpi_definition_revisions WHERE org_id = NEW.org_id AND definition_id = NEW.id;
        INSERT INTO kpi_definition_revisions (id, org_id, definition_id, revision, snapshot, actor_id, actor_name)
          VALUES (md5(random()::text || clock_timestamp()::text), NEW.org_id, NEW.id, next_revision, to_jsonb(NEW), 'system', 'Definition writer');
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER kpi_definition_revision_capture AFTER INSERT OR UPDATE ON kpi_definitions
        FOR EACH ROW EXECUTE FUNCTION record_kpi_definition_revision();
    `,
  },
  {
    id: 42,
    name: "KPI tanim yapisal dogrulamasi ve revizyon baglantilari",
    sql: `
      ALTER TABLE kpi_definition_approvals
        ADD CONSTRAINT kpi_definition_approvals_revision_fk
        FOREIGN KEY (org_id, definition_id, revision)
        REFERENCES kpi_definition_revisions(org_id, definition_id, revision);
      CREATE TABLE kpi_definition_validations (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        definition_id TEXT NOT NULL, revision INTEGER NOT NULL, definition_hash TEXT NOT NULL,
        validated_by_id TEXT NOT NULL, validated_by_name TEXT NOT NULL, validated_role TEXT NOT NULL,
        permission TEXT NOT NULL CHECK (permission = 'validate_kpi_definition'),
        checks JSONB NOT NULL, validated_at TIMESTAMPTZ NOT NULL DEFAULT now(), audit_event_id TEXT NOT NULL,
        UNIQUE (org_id, definition_id, revision),
        FOREIGN KEY (org_id, definition_id, revision)
          REFERENCES kpi_definition_revisions(org_id, definition_id, revision)
      );
      CREATE INDEX kpi_definition_validations_org ON kpi_definition_validations(org_id, definition_id, validated_at DESC);
      CREATE TRIGGER kpi_definition_validations_append_only BEFORE UPDATE OR DELETE ON kpi_definition_validations
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE OR REPLACE FUNCTION record_kpi_definition_revision()
      RETURNS trigger AS $$
      DECLARE next_revision INTEGER;
      DECLARE actor_id TEXT;
      DECLARE actor_name TEXT;
      BEGIN
        IF TG_OP = 'UPDATE' AND
          (to_jsonb(OLD) - 'governance_state' - 'approved_revision' - 'created_at') =
          (to_jsonb(NEW) - 'governance_state' - 'approved_revision' - 'created_at') THEN
          RETURN NEW;
        END IF;
        SELECT COALESCE(max(revision), 0) + 1 INTO next_revision
          FROM kpi_definition_revisions WHERE org_id = NEW.org_id AND definition_id = NEW.id;
        actor_id := COALESCE(NULLIF(current_setting('abys.actor_id', true), ''), 'system');
        actor_name := COALESCE(NULLIF(current_setting('abys.actor_name', true), ''), 'System / import');
        INSERT INTO kpi_definition_revisions (id, org_id, definition_id, revision, snapshot, actor_id, actor_name)
          VALUES (md5(random()::text || clock_timestamp()::text), NEW.org_id, NEW.id, next_revision, to_jsonb(NEW), actor_id, actor_name);
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `,
  },
  {
    id: 43,
    name: "Dis baglam kaynaklari, gozetimler ve vaka baglantilari",
    sql: `
      CREATE TABLE external_context_sources (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        provider TEXT NOT NULL, category TEXT NOT NULL, name TEXT NOT NULL,
        source_uri TEXT NOT NULL, license_id TEXT NOT NULL, license_url TEXT,
        terms_url TEXT, attribution_text TEXT NOT NULL,
        access_mode TEXT NOT NULL CHECK (access_mode IN ('api','manual','connector')),
        created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, provider, source_uri, license_id)
      );
      CREATE TABLE external_context_observations (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        source_id TEXT NOT NULL REFERENCES external_context_sources(id), external_id TEXT NOT NULL,
        topic TEXT NOT NULL, geography TEXT NOT NULL, summary TEXT NOT NULL,
        published_at TIMESTAMPTZ NOT NULL, observed_at TIMESTAMPTZ NOT NULL,
        retrieved_at TIMESTAMPTZ NOT NULL DEFAULT now(), valid_from TIMESTAMPTZ, valid_to TIMESTAMPTZ,
        relevance_score REAL NOT NULL CHECK (relevance_score >= 0 AND relevance_score <= 1),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        source_uri TEXT NOT NULL, attribution_text TEXT NOT NULL, license_id TEXT NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb, content_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, source_id, external_id),
        CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
      );
      CREATE INDEX external_context_observations_org_time ON external_context_observations(org_id, observed_at DESC);
      CREATE INDEX external_context_observations_topic ON external_context_observations(org_id, topic, geography, observed_at DESC);
      CREATE TABLE external_context_reviews (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        observation_id TEXT NOT NULL REFERENCES external_context_observations(id),
        decision TEXT NOT NULL CHECK (decision IN ('accepted','rejected')),
        reviewer_id TEXT NOT NULL, reviewer_name TEXT NOT NULL, reviewer_role TEXT NOT NULL,
        permission TEXT NOT NULL CHECK (permission = 'approve_external_context'),
        note TEXT, audit_event_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX external_context_reviews_latest ON external_context_reviews(org_id, observation_id, created_at DESC);
      CREATE TABLE decision_case_external_context (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        case_id TEXT NOT NULL REFERENCES decision_cases(id),
        observation_id TEXT NOT NULL REFERENCES external_context_observations(id),
        linked_by_id TEXT NOT NULL, linked_by_name TEXT NOT NULL, link_reason TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, case_id, observation_id)
      );
      CREATE INDEX decision_case_external_context_case ON decision_case_external_context(org_id, case_id, created_at DESC);
      CREATE TRIGGER external_context_sources_append_only BEFORE UPDATE OR DELETE ON external_context_sources
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE TRIGGER external_context_observations_append_only BEFORE UPDATE OR DELETE ON external_context_observations
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE TRIGGER external_context_reviews_append_only BEFORE UPDATE OR DELETE ON external_context_reviews
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
      CREATE TRIGGER decision_case_external_context_append_only BEFORE UPDATE OR DELETE ON decision_case_external_context
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
    `,
  },
  {
    id: 44,
    name: "Sinyal war-room notlari",
    sql: `
      CREATE TABLE signal_notes (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        signal_id TEXT NOT NULL REFERENCES signals(id),
        author_id TEXT NOT NULL, author_name TEXT NOT NULL,
        note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 2000),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX signal_notes_org_signal ON signal_notes(org_id, signal_id, created_at DESC);
      CREATE TRIGGER signal_notes_append_only BEFORE UPDATE OR DELETE ON signal_notes
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
    `,
  },
  {
    id: 45,
    name: "Tenant kapsamli kaydedilmis raporlar",
    sql: `
      CREATE TABLE saved_reports (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
        report_type TEXT NOT NULL, role_id TEXT NOT NULL,
        content TEXT NOT NULL CHECK (length(content) <= 20000),
        created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        deleted_at TIMESTAMPTZ, deleted_by_id TEXT,
        CHECK ((deleted_at IS NULL) = (deleted_by_id IS NULL))
      );
      CREATE INDEX saved_reports_org_created ON saved_reports(org_id, created_at DESC) WHERE deleted_at IS NULL;
    `,
  },

  {
    id: 46,
    name: "ilk kurum yoneticisi: tek kullanimlik kurulum kilidi",
    sql: `
      -- Tek satırlık kilit UPDATE'i eşzamanlı ilk kurulum isteklerini serialize eder.
      -- Önce claim alınır, kurum/kullanıcı yazılır, sonra FK alanları tamamlanır.
      CREATE TABLE initial_admin_bootstrap (
        id SMALLINT PRIMARY KEY CHECK (id = 1),
        claimed_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        organization_id TEXT REFERENCES organizations(id),
        user_id TEXT REFERENCES users(id),
        CHECK (
          (completed_at IS NULL AND organization_id IS NULL AND user_id IS NULL)
          OR
          (completed_at IS NOT NULL AND claimed_at IS NOT NULL
            AND organization_id IS NOT NULL AND user_id IS NOT NULL)
        )
      );
      INSERT INTO initial_admin_bootstrap (id) VALUES (1);

      CREATE OR REPLACE FUNCTION prevent_initial_admin_bootstrap_reopen()
      RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'initial_admin_bootstrap: DELETE yasak';
        END IF;
        IF OLD.completed_at IS NOT NULL THEN
          RAISE EXCEPTION 'initial_admin_bootstrap: tamamlanan kurulum degistirilemez';
        END IF;
        IF OLD.claimed_at IS NOT NULL AND NEW.completed_at IS NULL THEN
          RAISE EXCEPTION 'initial_admin_bootstrap: claim geri alinamaz';
        END IF;
        IF NEW.completed_at IS NOT NULL AND (
          NEW.claimed_at IS NULL OR NEW.organization_id IS NULL OR NEW.user_id IS NULL
        ) THEN
          RAISE EXCEPTION 'initial_admin_bootstrap: tamamlanan kurulum eksik';
        END IF;
        IF NEW.completed_at IS NULL AND (
          NEW.organization_id IS NOT NULL OR NEW.user_id IS NOT NULL
        ) THEN
          RAISE EXCEPTION 'initial_admin_bootstrap: kurum/user yalnizca tamamlanirken baglanir';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      CREATE TRIGGER initial_admin_bootstrap_once
        BEFORE UPDATE OR DELETE ON initial_admin_bootstrap
        FOR EACH ROW EXECUTE FUNCTION prevent_initial_admin_bootstrap_reopen();
    `,
  },
  {
    id: 47,
    name: "konnektor senkronu: zeka hatti asama durumu",
    sql: `
      -- Yıkıcı değil: yalnızca nullable sütun ekler. Senkron commit edildikten
      -- sonra çalışan KPI zekâ hattının (sinyal → karar vakası) sonucu artık
      -- çalıştırma kaydında kalıcıdır; zamanlanmış senkronda da hangi aşamanın
      -- başarısız olduğu görülebilir.
      ALTER TABLE connector_sync_runs ADD COLUMN intelligence_status TEXT;
      ALTER TABLE connector_sync_runs ADD COLUMN intelligence_detail JSONB;
      ALTER TABLE connector_sync_runs ADD COLUMN intelligence_finished_at TIMESTAMPTZ;
      CREATE INDEX connector_runs_intelligence
        ON connector_sync_runs(org_id, intelligence_status, started_at DESC);
    `,
  },
  {
    id: 48,
    name: "model calisma kaydi: token ve kredi kullanimi",
    sql: `
      -- Yıkıcı değil: yalnızca nullable sütun ekler. Sağlayıcının yanıtta
      -- bildirdiği kullanım (token sayıları, EVREN kredi tüketimi/kalan) her AI
      -- koşusuyla saklanır; değer bildirilmezse NULL kalır, tahmin yazılmaz.
      ALTER TABLE model_runs ADD COLUMN prompt_tokens INTEGER;
      ALTER TABLE model_runs ADD COLUMN completion_tokens INTEGER;
      ALTER TABLE model_runs ADD COLUMN reasoning_tokens INTEGER;
      ALTER TABLE model_runs ADD COLUMN credits_charged NUMERIC;
      ALTER TABLE model_runs ADD COLUMN credits_remaining NUMERIC;
      ALTER TABLE model_runs ADD COLUMN responded_model TEXT;
      ALTER TABLE model_runs ADD COLUMN call_count INTEGER;
    `,
  },
  {
    id: 49,
    name: "sektorel istihbarat: kurum sektor odagi ve cozum araci calismalari",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablolar. Kurumun seçtiği NACE sektörü,
      -- ölçek, çalışma modeli ve öncelikli sorunları; çözüm aracı çalıştırma
      -- sonuçları (örnek veri / yüklenen veri ayrımıyla) ve bağlandığı karar vakası.
      CREATE TABLE sector_focus (
        org_id          TEXT PRIMARY KEY REFERENCES organizations(id),
        nace_code       TEXT NOT NULL,
        scale           TEXT NOT NULL CHECK (scale IN ('micro','small','medium','large')),
        operating_model TEXT NOT NULL CHECK (operating_model IN ('b2b','b2c','mixed','public')),
        priorities      JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_by      TEXT NOT NULL,
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE solution_runs (
        id            TEXT PRIMARY KEY,
        org_id        TEXT NOT NULL REFERENCES organizations(id),
        tool_id       TEXT NOT NULL,
        nace_code     TEXT,
        problem_id    TEXT,
        data_source   TEXT NOT NULL CHECK (data_source IN ('sample','upload')),
        source_name   TEXT,
        rows_used     INTEGER NOT NULL,
        rows_rejected INTEGER NOT NULL,
        ok            BOOLEAN NOT NULL,
        result        JSONB NOT NULL,
        case_id       TEXT,
        created_by    TEXT NOT NULL,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX solution_runs_org ON solution_runs(org_id, created_at DESC);
    `,
  },
  {
    id: 50,
    name: "sektorel istihbarat: bagli veri kaynagi ve veriyle olculen sonuc",
    sql: `
      -- Yıkıcı değil: mevcut satırlar korunur. (1) Çözüm aracı artık konnektörle
      -- senkronlanmış kanonik veriden de çalışabilir ('connected'). (2) Karar
      -- sonrası aynı aracın yeni veriyle yeniden çalıştırılması, başlangıç
      -- çalıştırmasına bağlanarak sonucu veriyle ölçer (baseline_run_id).
      ALTER TABLE solution_runs DROP CONSTRAINT IF EXISTS solution_runs_data_source_check;
      ALTER TABLE solution_runs ADD CONSTRAINT solution_runs_data_source_check
        CHECK (data_source IN ('sample','upload','connected'));
      ALTER TABLE solution_runs ADD COLUMN baseline_run_id TEXT;
      ALTER TABLE solution_runs ADD COLUMN outcome_id TEXT;
      CREATE UNIQUE INDEX solution_runs_one_followup_per_baseline
        ON solution_runs(org_id, baseline_run_id) WHERE baseline_run_id IS NOT NULL;
    `,
  },
  {
    id: 51,
    name: "sektorel istihbarat: senkron sonrasi otomatik sonuc takibi kaydi",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablo. Her (başlangıç analizi, senkron çalıştırması) çifti için
      -- en fazla bir kayıt: otomatik izleme idempotenttir, durumu ve nedeni saklanır.
      CREATE TABLE outcome_followups (
        id              TEXT PRIMARY KEY,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        baseline_run_id TEXT NOT NULL,
        sync_run_id     TEXT NOT NULL,
        decision_id     TEXT,
        status          TEXT NOT NULL CHECK (status IN ('running','measured','skipped','failed')),
        reason          TEXT,
        followup_run_id TEXT,
        outcome_id      TEXT,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at     TIMESTAMPTZ,
        UNIQUE (org_id, baseline_run_id, sync_run_id)
      );
      CREATE INDEX outcome_followups_org ON outcome_followups(org_id, created_at DESC);
    `,
  },
  {
    id: 52,
    name: "kur donusumu: bulten onbellegi, kurlar ve kurum kur ayarlari",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablolar. Kurlar küresel (kamuya açık) veridir; orijinal tutarlar
      -- hiçbir kayıtta değiştirilmez, dönüşüm analiz anında yapılır ve kullanılan kur kanıtta saklanır.
      CREATE TABLE fx_bulletins (
        provider      TEXT NOT NULL,
        bulletin_date DATE NOT NULL,
        status        TEXT NOT NULL CHECK (status IN ('published','absent')),
        bulletin_no   TEXT,
        source_url    TEXT,
        fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (provider, bulletin_date)
      );
      CREATE TABLE fx_rates (
        provider      TEXT NOT NULL,
        bulletin_date DATE NOT NULL,
        currency      TEXT NOT NULL,
        rate_type     TEXT NOT NULL CHECK (rate_type IN ('forex_buying','forex_selling')),
        rate          NUMERIC(24,10) NOT NULL CHECK (rate > 0),
        unit          INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (provider, bulletin_date, currency, rate_type)
      );
      CREATE INDEX fx_rates_lookup ON fx_rates(provider, currency, rate_type, bulletin_date DESC);
      CREATE TABLE fx_settings (
        org_id             TEXT PRIMARY KEY REFERENCES organizations(id),
        base_currency      TEXT NOT NULL DEFAULT 'TRY' CHECK (base_currency ~ '^[A-Z]{3}$'),
        provider           TEXT NOT NULL DEFAULT 'tcmb',
        rate_type          TEXT NOT NULL DEFAULT 'forex_buying' CHECK (rate_type IN ('forex_buying','forex_selling')),
        max_staleness_days INTEGER NOT NULL DEFAULT 10 CHECK (max_staleness_days BETWEEN 1 AND 30),
        same_day_rule      BOOLEAN NOT NULL DEFAULT false,
        updated_by         TEXT NOT NULL,
        updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 53,
    name: "kur: referans kur turu (ECB) icin kisit genisletme",
    sql: `
      -- Yıkıcı değil: yalnızca CHECK kısıtları 'reference' değerini de kabul edecek şekilde genişler; veri değişmez.
      ALTER TABLE fx_rates DROP CONSTRAINT IF EXISTS fx_rates_rate_type_check;
      ALTER TABLE fx_rates ADD CONSTRAINT fx_rates_rate_type_check CHECK (rate_type IN ('forex_buying','forex_selling','reference'));
      ALTER TABLE fx_settings DROP CONSTRAINT IF EXISTS fx_settings_rate_type_check;
      ALTER TABLE fx_settings ADD CONSTRAINT fx_settings_rate_type_check CHECK (rate_type IN ('forex_buying','forex_selling','reference'));
    `,
  },
  {
    id: 54,
    name: "kur: kur basina saglayici katki ayrintilari (Frankfurter)",
    sql: `
      -- Yıkıcı değil: yalnızca boş bırakılabilir JSONB sütunu eklenir; TCMB/ECB satırları NULL kalır.
      ALTER TABLE fx_rates ADD COLUMN IF NOT EXISTS provider_details JSONB;
    `,
  },
  {
    id: 55,
    name: "dis veri saglayicilari: kurum ayarlari, senkron kayitlari, ortak API onbellegi ve istek araligi",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablolar. Dış bağlam gözlemleri mevcut external_context_* tablolarında kalır.
      -- external_source_settings / external_sync_runs kurum (org_id) kapsamlıdır; external_api_cache ve
      -- external_api_state kamuya açık sağlayıcı verisi/istek hızı içindir (kurum verisi içermez).
      CREATE TABLE external_source_settings (
        org_id           TEXT NOT NULL REFERENCES organizations(id),
        provider         TEXT NOT NULL CHECK (provider IN ('weatherapi','gdelt','worldbank')),
        enabled          BOOLEAN NOT NULL DEFAULT false,
        config           JSONB NOT NULL DEFAULT '{}'::jsonb,
        interval_minutes INTEGER NOT NULL CHECK (interval_minutes BETWEEN 15 AND 43200),
        state            JSONB NOT NULL DEFAULT '{}'::jsonb,
        next_run_at      TIMESTAMPTZ,
        updated_by       TEXT NOT NULL,
        updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (org_id, provider)
      );
      CREATE TABLE external_sync_runs (
        id             TEXT PRIMARY KEY,
        org_id         TEXT NOT NULL REFERENCES organizations(id),
        provider       TEXT NOT NULL,
        trigger        TEXT NOT NULL CHECK (trigger IN ('manual','scheduled')),
        status         TEXT NOT NULL CHECK (status IN ('running','success','partial','failed','skipped')),
        started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at    TIMESTAMPTZ,
        api_calls      INTEGER NOT NULL DEFAULT 0,
        cache_hits     INTEGER NOT NULL DEFAULT 0,
        fetched        INTEGER NOT NULL DEFAULT 0,
        ingested       INTEGER NOT NULL DEFAULT 0,
        duplicates     INTEGER NOT NULL DEFAULT 0,
        skipped        INTEGER NOT NULL DEFAULT 0,
        rate_limited   BOOLEAN NOT NULL DEFAULT false,
        error_code     TEXT,
        error_message  TEXT,
        actor          TEXT NOT NULL
      );
      CREATE INDEX external_sync_runs_org ON external_sync_runs(org_id, provider, started_at DESC);
      CREATE TABLE external_api_cache (
        provider   TEXT NOT NULL,
        cache_key  TEXT NOT NULL,
        body       JSONB NOT NULL,
        fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (provider, cache_key)
      );
      CREATE INDEX external_api_cache_expiry ON external_api_cache(expires_at);
      CREATE TABLE external_api_state (
        provider        TEXT PRIMARY KEY,
        next_allowed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        backoff_until   TIMESTAMPTZ,
        failures        INTEGER NOT NULL DEFAULT 0,
        last_status     INTEGER,
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 56,
    name: "kuresel dis veri: genis saglayici listesi, saglayici kotasi ve kurum maruziyet profili",
    sql: `
      -- Yıkıcı değil: veri silinmez. Sağlayıcı listesi kod tarafındaki kayıt defterinde tutulur; sabit 3'lü CHECK
      -- yerine biçim kontrolü konur. Kota sayaçları kamuya açık sağlayıcı durumudur (kurum verisi içermez).
      ALTER TABLE external_source_settings DROP CONSTRAINT IF EXISTS external_source_settings_provider_check;
      ALTER TABLE external_source_settings ADD CONSTRAINT external_source_settings_provider_format CHECK (provider ~ '^[a-z][a-z0-9_]{1,39}$');
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS quota_day DATE;
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS calls_day INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS quota_month TEXT;
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS calls_month INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS last_success_at TIMESTAMPTZ;
      ALTER TABLE external_api_state ADD COLUMN IF NOT EXISTS last_error_at TIMESTAMPTZ;
      CREATE TABLE external_org_exposure (
        org_id     TEXT PRIMARY KEY REFERENCES organizations(id),
        profile    JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 57,
    name: "KPI toplulastirma kokeni: donemsel gozlem, veri kalitesi ve kaynak kayitlar",
    sql: `
      -- Eklemeli: mevcut tablo değişmez, veri silinmez. Ham konnektör
      -- kayıtlarından dönemsel olarak toplulaştırılan her KPI gözleminin
      -- kökenini tutar: dönem (yerel takvim + saat dilimi), yöntem, formül,
      -- kullanılan/dışlanan kayıt sayıları, veri kalitesi durumu ve kaynak
      -- kayıt kimlikleri. Yalnızca 'complete' gözlemler kpi_values'a yazılır;
      -- 'partial' ve 'not_calculable' burada gerekçesiyle görünür kalır.
      CREATE TABLE kpi_aggregate_observations (
        id                         TEXT PRIMARY KEY,
        org_id                     TEXT NOT NULL REFERENCES organizations(id),
        config_id                  TEXT NOT NULL,
        dataset_id                 TEXT NOT NULL,
        entity                     TEXT NOT NULL,
        contract_key               TEXT NOT NULL,
        label                      TEXT NOT NULL,
        pack_id                    TEXT NOT NULL,
        pack_version               INTEGER NOT NULL,
        granularity                TEXT NOT NULL CHECK (granularity IN ('day','month')),
        timezone                   TEXT NOT NULL,
        period_key                 TEXT NOT NULL,
        period_start               TIMESTAMPTZ NOT NULL,
        period_end                 TIMESTAMPTZ NOT NULL,
        status                     TEXT NOT NULL CHECK (status IN ('complete','partial','not_calculable')),
        value                      TEXT,
        kpi_value_id               TEXT,
        method                     TEXT NOT NULL,
        formula                    TEXT NOT NULL,
        function_name              TEXT NOT NULL,
        unit                       TEXT NOT NULL,
        currency                   TEXT,
        records_used               INTEGER NOT NULL,
        records_excluded           INTEGER NOT NULL,
        records_outside_population INTEGER NOT NULL,
        reasons                    JSONB NOT NULL,
        detail                     JSONB NOT NULL,
        run_id                     TEXT,
        computed_at                TIMESTAMPTZ NOT NULL
      );
      CREATE UNIQUE INDEX kpi_aggregate_observations_identity
        ON kpi_aggregate_observations(org_id, config_id, entity, contract_key, granularity, timezone, period_key);
      CREATE INDEX kpi_aggregate_observations_org_label
        ON kpi_aggregate_observations(org_id, label, period_start DESC);
    `,
  },
  {
    id: 58,
    name: "KPI seri birlestirme sozlesmesi: ayni etiketli farkli konnektor kaynaklari yalnizca acik sozlesmeyle tek seride",
    sql: `
      CREATE TABLE kpi_series_merge_contracts (
        id          TEXT PRIMARY KEY,
        org_id      TEXT NOT NULL REFERENCES organizations(id),
        label       TEXT NOT NULL,
        method      TEXT NOT NULL CHECK (method IN ('pooled_measures','union')),
        config_ids  JSONB NOT NULL,
        rationale   TEXT NOT NULL,
        created_by  TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX kpi_series_merge_contracts_label
        ON kpi_series_merge_contracts(org_id, label);
    `,
  },
  {
    id: 59,
    name: "tahmin anlik goruntusu kaynak kapsami: gerceklesen deger yalnizca ayni kaynak kapsamindan",
    sql: `
      -- Yalnızca ekleme: eski satırlar NULL kalır (kaynağı bilinmiyor) ve silinmez.
      -- series_scope: tahmin serisinin kapsamı ("org" | "connector:<id>" | "merged")
      -- scope_resolution: single | explicit | merged
      -- source_scopes: seriye satırı katılan kapsamlar (JSON dizi)
      -- dataset_id: seri tek bir konnektör veri kümesine dayanıyorsa o veri kümesi
      -- merge_contract: birleşik seride anlık görüntü anındaki sözleşme {id, method, configIds}
      ALTER TABLE forecast_snapshots ADD COLUMN series_scope TEXT;
      ALTER TABLE forecast_snapshots ADD COLUMN scope_resolution TEXT;
      ALTER TABLE forecast_snapshots ADD COLUMN source_scopes JSONB;
      ALTER TABLE forecast_snapshots ADD COLUMN dataset_id TEXT;
      ALTER TABLE forecast_snapshots ADD COLUMN merge_contract JSONB;
    `,
  },

  {
    id: 60,
    name: "KPI kaynak alan eşleme kanıtı ve keşfedildi-eşlendi yönetişim geçişi",
    sql: `
      -- Package-sourced KPI drafts start as discovered. Older, unmapped
      -- calculable defaults are conservatively reclassified; manual KPIs stay unchanged.
      UPDATE kpi_definitions
         SET governance_state = 'discovered'
       WHERE source = 'industry-pack' AND governance_state = 'calculable';

      ALTER TABLE connector_config_versions
        ADD CONSTRAINT connector_config_versions_evidence_identity
        UNIQUE (id, org_id, config_id, version);

      CREATE TABLE kpi_definition_mapping_evidence (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id),
        definition_id TEXT NOT NULL REFERENCES kpi_definitions(id),
        connector_config_id TEXT NOT NULL REFERENCES connector_configs(id),
        connector_config_version_id TEXT NOT NULL,
        connector_config_version INTEGER NOT NULL CHECK (connector_config_version >= 1),
        industry_kpi_key TEXT NOT NULL,
        pack_id TEXT NOT NULL,
        pack_version INTEGER NOT NULL CHECK (pack_version >= 1),
        required_fields JSONB NOT NULL,
        source_field_map JSONB NOT NULL,
        mapping_hash TEXT NOT NULL CHECK (mapping_hash ~ '^[0-9a-f]{64}$'),
        source_run_id TEXT,
        approved_by_id TEXT NOT NULL REFERENCES users(id),
        approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (org_id, definition_id, connector_config_version_id),
        FOREIGN KEY (connector_config_version_id, org_id, connector_config_id, connector_config_version)
          REFERENCES connector_config_versions(id, org_id, config_id, version)
      );
      CREATE INDEX kpi_definition_mapping_evidence_definition
        ON kpi_definition_mapping_evidence(org_id, definition_id, approved_at DESC);
      CREATE INDEX kpi_definition_mapping_evidence_connector
        ON kpi_definition_mapping_evidence(org_id, connector_config_id, connector_config_version);
      CREATE TRIGGER kpi_definition_mapping_evidence_append_only
        BEFORE UPDATE OR DELETE ON kpi_definition_mapping_evidence
        FOR EACH ROW EXECUTE FUNCTION prevent_kpi_definition_history_mutation();
    `,
  },

  {
    id: 61,
    name: "kurum yonetisim politikasi: dort goz (hazirlayan/yazan onaylayamaz) secimi",
    sql: `
      -- Kurum başına onay yönetişimi. Satır yoksa veya alan false ise mevcut davranış
      -- (tek kişi onayı) sürer; açık seçim yalnızca yetkili yönetici tarafından yapılır.
      CREATE TABLE governance_policies (
        org_id TEXT PRIMARY KEY REFERENCES organizations(id),
        four_eyes_execution BOOLEAN NOT NULL DEFAULT false,
        four_eyes_kpi_approval BOOLEAN NOT NULL DEFAULT false,
        updated_by_id TEXT,
        updated_by_name TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 62,
    name: "karar gozden gecirme planlamasi: planlama zamani ve planlayan",
    sql: `
      -- Yıkıcı değil: yalnızca boş sütun ekler. review_date (migration'da mevcut) ile birlikte
      -- gözden geçirmenin ne zaman/kim tarafından planlandığını tutar; bu zamandan sonra
      -- kaydedilen bir sonuç gözden geçirmeyi tamamlanmış sayar.
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS review_scheduled_at TIMESTAMPTZ;
      ALTER TABLE decision_records ADD COLUMN IF NOT EXISTS review_scheduled_by TEXT;
      CREATE INDEX IF NOT EXISTS decision_records_review ON decision_records(org_id, review_date) WHERE review_date IS NOT NULL;
    `,
  },
  {
    id: 63,
    name: "karar vakasi sahipligi: karar sahibi ve karar son tarihi",
    sql: `
      -- Yıkıcı değil: yalnızca boş sütunlar. Açık vakanın kararından sorumlu kişi ve
      -- kararın verilmesi gereken takvim günü (UTC gece yarısı); kim/ne zaman atadı.
      ALTER TABLE decision_cases ADD COLUMN IF NOT EXISTS assignee_id TEXT;
      ALTER TABLE decision_cases ADD COLUMN IF NOT EXISTS assignee_name TEXT;
      ALTER TABLE decision_cases ADD COLUMN IF NOT EXISTS decide_by TIMESTAMPTZ;
      ALTER TABLE decision_cases ADD COLUMN IF NOT EXISTS assigned_by TEXT;
      ALTER TABLE decision_cases ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS decision_cases_assignee ON decision_cases(org_id, assignee_id) WHERE assignee_id IS NOT NULL;
    `,
  },
  {
    id: 64,
    name: "aksiyon engelleri: engel bildirimi ve cozum gecmisi",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablo. Bir aksiyonun ilerlemesini durduran engel, neye
      -- ihtiyaç olduğu, kim bildirdi/çözdü ve nasıl çözüldü; aksiyon başına en fazla bir açık engel.
      CREATE TABLE action_blockers (
        id               TEXT PRIMARY KEY,
        org_id           TEXT NOT NULL REFERENCES organizations(id),
        action_id        TEXT NOT NULL REFERENCES actions(id),
        reason           TEXT NOT NULL,
        needs            TEXT,
        raised_by_id     TEXT NOT NULL,
        raised_by_name   TEXT NOT NULL,
        raised_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolution       TEXT,
        resolved_by_id   TEXT,
        resolved_by_name TEXT,
        resolved_at      TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX action_blockers_one_open ON action_blockers(org_id, action_id) WHERE resolved_at IS NULL;
      CREATE INDEX action_blockers_org ON action_blockers(org_id, raised_at DESC);
    `,
  },
  {
    id: 65,
    name: "giris guvenligi: iki adimli dogrulama ve kalici deneme sayaci",
    sql: `
      -- Yıkıcı değil: yalnızca iki yeni tablo. TOTP sırrı uygulama anahtarıyla şifreli,
      -- kurtarma kodları ve sayaç anahtarları yalnızca hash olarak saklanır.
      CREATE TABLE user_mfa (
        user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        secret          TEXT NOT NULL,
        last_step       BIGINT NOT NULL DEFAULT 0,
        recovery_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
        enabled_at      TIMESTAMPTZ,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX user_mfa_org ON user_mfa(org_id);
      CREATE TABLE auth_throttle (
        key      TEXT PRIMARY KEY,
        count    INTEGER NOT NULL,
        reset_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX auth_throttle_reset ON auth_throttle(reset_at);
    `,
  },
  {
    id: 66,
    name: "kar merkezi: takibe alinan bulgular ve baslangic olcusu",
    sql: `
      -- Yıkıcı değil: yalnızca yeni tablo. Kullanıcının takibe aldığı bulgu ve o günkü
      -- ölçü; sonuç satış kayıtlarından her okumada yeniden hesaplanır, saklanmaz.
      CREATE TABLE insight_followups (
        id              TEXT PRIMARY KEY,
        org_id          TEXT NOT NULL REFERENCES organizations(id),
        config_id       TEXT NOT NULL,
        kind            TEXT NOT NULL,
        product_id      TEXT NOT NULL,
        product_name    TEXT NOT NULL,
        note            TEXT,
        baseline        JSONB NOT NULL,
        created_by_id   TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
        closed_by_name  TEXT,
        closed_at       TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX insight_followups_open ON insight_followups(org_id, config_id, kind, product_id) WHERE closed_at IS NULL;
      CREATE INDEX insight_followups_org ON insight_followups(org_id, created_at DESC);
      -- Dönem sorguları (dün, geçen ay, son 90 gün) yüz binlerce satırı baştan okumasın.
      -- İfade src/lib/db/repos/sales-facts.ts içindeki DAY ile aynıdır.
      CREATE INDEX connector_records_sale_day ON connector_records (org_id, config_id, (left(COALESCE(data->'fields'->>'order_date', data->'fields'->>'orderDate', data->'fields'->>'date'), 10)))
        WHERE entity = 'order_line';
    `,
  },

];
