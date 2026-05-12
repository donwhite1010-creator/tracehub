-- events_wide: a flattened wide view over Umami v2's EAV-style schema,
-- intended for Metabase / ad-hoc analytics consumers.
--
-- This is a regular VIEW (live, no extra storage). If you ever feel it's slow
-- (typically beyond ~10M events on a small VPS), drop it and re-create as a
-- MATERIALIZED VIEW with a periodic REFRESH MATERIALIZED VIEW CONCURRENTLY.
--
-- Run as the Umami DB user inside the umami database:
--     docker exec -i track-umami-db psql -U umami -d umami < events_view.sql

DROP VIEW IF EXISTS events_wide;

CREATE OR REPLACE VIEW events_wide AS
SELECT
    e.event_id,
    e.created_at                                                   AS ts,
    -- Project dimension. SDK always sends app_id in event_data; fall back to
    -- Umami's website.name if absent.
    COALESCE(
        MAX(d.string_value) FILTER (WHERE d.data_key = 'app_id'),
        w.name
    )                                                              AS app_id,
    w.website_id,
    e.event_name,
    e.event_type,                                                   -- 1=pageview, 2=custom
    e.url_path,
    NULLIF(e.url_query, '')                                        AS url_query,
    e.referrer_domain,
    e.referrer_path,
    e.page_title,
    e.session_id,
    e.visit_id,
    -- Identity (U)
    MAX(d.string_value) FILTER (WHERE d.data_key = 'user_id')      AS user_id,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'anonymous_id') AS anonymous_id,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'session_id')   AS sdk_session_id,
    MAX(d.number_value) FILTER (WHERE d.data_key = 'session_seq')  AS session_seq,
    -- Build / env
    MAX(d.string_value) FILTER (WHERE d.data_key = 'env')          AS env,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'app_version')  AS app_version,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'build_id')     AS build_id,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'ua_brief')     AS ua_brief,
    MAX(d.string_value) FILTER (WHERE d.data_key = 'tz')           AS tz,
    -- Session enrichment from Umami's session table
    s.browser,
    s.os,
    s.device,
    s.country,
    s.subdivision1                                                 AS region,
    s.city,
    s.language,
    -- Whether the event was sent from the server SDK (vs browser)
    MAX(d.string_value) FILTER (WHERE d.data_key = 'source')       AS source,
    -- All remaining attributes as JSONB for ad-hoc filtering.
    -- Use ->> 'key' in Metabase to extract specific business props.
    COALESCE(
        jsonb_object_agg(
            d.data_key,
            CASE
                WHEN d.string_value IS NOT NULL THEN to_jsonb(d.string_value)
                WHEN d.number_value IS NOT NULL THEN to_jsonb(d.number_value)
                WHEN d.date_value   IS NOT NULL THEN to_jsonb(d.date_value)
                ELSE 'null'::jsonb
            END
        ) FILTER (WHERE d.data_key IS NOT NULL),
        '{}'::jsonb
    )                                                              AS props
FROM website_event e
JOIN website w        ON w.website_id  = e.website_id
LEFT JOIN session s   ON s.session_id  = e.session_id
LEFT JOIN event_data d ON d.website_event_id = e.event_id
GROUP BY
    e.event_id, e.created_at, w.website_id, w.name,
    e.event_name, e.event_type,
    e.url_path, e.url_query, e.referrer_domain, e.referrer_path, e.page_title,
    e.session_id, e.visit_id,
    s.browser, s.os, s.device, s.country, s.subdivision1, s.city, s.language;

COMMENT ON VIEW events_wide IS
  'Flattened event log for analytics (Metabase). Live view over Umami v2 schema.';

-- Quick smoke query (uncomment to run manually):
-- SELECT app_id, event_name, count(*) AS n, max(ts) AS last_seen
-- FROM events_wide
-- WHERE ts > now() - interval '7 days'
-- GROUP BY 1, 2
-- ORDER BY 1, 3 DESC;
