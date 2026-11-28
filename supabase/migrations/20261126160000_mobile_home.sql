BEGIN;

CREATE TABLE public.mobile_home_layouts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  layout jsonb CHECK (layout IS NULL OR jsonb_typeof(layout) = 'object')
);

CREATE TABLE public.mobile_home_deadlines (
  user_id uuid NOT NULL REFERENCES public.mobile_home_layouts(user_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  course text CHECK (char_length(course) <= 100),
  due_date date NOT NULL,
  due_at timestamptz,
  completed boolean NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE public.mobile_home_operation_receipts (
  user_id uuid NOT NULL REFERENCES public.mobile_home_layouts(user_id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  intent_hash bytea NOT NULL CHECK (octet_length(intent_hash) = 32),
  revision bigint NOT NULL CHECK (revision > 0),
  PRIMARY KEY (user_id, operation_id)
);

ALTER TABLE public.mobile_home_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_home_deadlines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_home_operation_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.mobile_home_layouts, public.mobile_home_deadlines,
  public.mobile_home_operation_receipts FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_mobile_home(p_subject uuid, p_pending uuid[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'revision', COALESCE(layout.revision, 0),
    'layout', layout.layout,
    'deadlines', COALESCE((
      SELECT jsonb_agg(to_jsonb(deadline) - 'user_id' ORDER BY deadline.due_date, deadline.id)
      FROM public.mobile_home_deadlines AS deadline
      WHERE deadline.user_id = owner.id
    ), '[]'::jsonb),
    'acknowledged', COALESCE((
      SELECT jsonb_agg(receipt.operation_id)
      FROM public.mobile_home_operation_receipts AS receipt
      WHERE receipt.user_id = owner.id
        AND receipt.operation_id = ANY ((COALESCE(p_pending, '{}'))[1:100])
    ), '[]'::jsonb)
  )
  FROM (SELECT auth.uid() AS id) AS owner
  LEFT JOIN public.mobile_home_layouts AS layout ON layout.user_id = owner.id
  WHERE owner.id = p_subject
$$;

CREATE FUNCTION public.save_mobile_home(
  p_subject uuid,
  p_expected_revision bigint,
  p_operation_id uuid,
  p_intent jsonb,
  p_change jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_revision bigint;
  v_receipt public.mobile_home_operation_receipts%ROWTYPE;
  v_layout jsonb;
  v_cards jsonb;
  v_value jsonb;
  v_id uuid;
  v_count integer;
  v_intent_hash bytea;
BEGIN
  IF v_user IS NULL OR v_user IS DISTINCT FROM p_subject THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL OR p_expected_revision IS NULL
    OR p_expected_revision < 0 OR jsonb_typeof(p_intent) IS DISTINCT FROM 'object'
    OR octet_length(p_intent::text) > 8192
    OR jsonb_typeof(p_change) IS DISTINCT FROM 'object'
    OR octet_length(p_change::text) > 65536 THEN
    RAISE EXCEPTION 'Invalid Home operation' USING ERRCODE = '22023';
  END IF;

  v_intent_hash := sha256(convert_to(p_intent::text, 'UTF8'));

  INSERT INTO public.mobile_home_layouts(user_id) VALUES (v_user)
    ON CONFLICT (user_id) DO NOTHING;
  SELECT revision INTO STRICT v_revision
    FROM public.mobile_home_layouts WHERE user_id = v_user FOR UPDATE;

  SELECT * INTO v_receipt FROM public.mobile_home_operation_receipts
    WHERE user_id = v_user AND operation_id = p_operation_id;
  IF FOUND THEN
    IF v_receipt.intent_hash IS DISTINCT FROM v_intent_hash THEN
      RAISE EXCEPTION 'Operation ID already used' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('status', 'accepted', 'revision', v_receipt.revision);
  END IF;
  IF v_revision <> p_expected_revision THEN
    RETURN jsonb_build_object('status', 'conflict', 'revision', v_revision);
  END IF;

  v_revision := v_revision + 1;
  IF p_change->>'type' = 'layout' THEN
    v_layout := p_change->'value';
    v_cards := v_layout->'cards';
    IF jsonb_typeof(v_layout) IS DISTINCT FROM 'object'
      OR v_layout->'version' IS DISTINCT FROM '1'::jsonb
      OR jsonb_typeof(v_cards) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Invalid Home layout' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(v_cards) > 24 OR EXISTS (
      SELECT FROM jsonb_array_elements(v_cards) AS card
      WHERE jsonb_typeof(card) <> 'object'
        OR jsonb_typeof(card->'id') IS DISTINCT FROM 'string'
        OR char_length(card->>'id') NOT BETWEEN 1 AND 80
        OR jsonb_typeof(card->'kind') IS DISTINCT FROM 'string'
        OR char_length(card->>'kind') NOT BETWEEN 1 AND 80
        OR jsonb_typeof(card->'version') IS DISTINCT FROM 'number'
        OR jsonb_typeof(card->'settings') IS DISTINCT FROM 'object'
    ) OR (SELECT count(DISTINCT card->>'id') FROM jsonb_array_elements(v_cards) AS card)
      <> jsonb_array_length(v_cards) THEN
      RAISE EXCEPTION 'Invalid Home cards' USING ERRCODE = '22023';
    END IF;
    UPDATE public.mobile_home_layouts SET layout = v_layout WHERE user_id = v_user;
  ELSIF p_change->>'type' IN ('create_deadline', 'edit_deadline', 'delete_deadline') THEN
    v_id := (p_change->>'id')::uuid;
    v_value := p_change->'value';
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Deadline ID required' USING ERRCODE = '22023';
    END IF;
    CASE p_change->>'type'
      WHEN 'create_deadline' THEN
        INSERT INTO public.mobile_home_deadlines
          (user_id, id, revision, title, course, due_date, due_at, completed)
        VALUES (v_user, v_id, v_revision, v_value->>'title', v_value->>'course',
          (v_value->>'due_date')::date, (v_value->>'due_at')::timestamptz,
          (v_value->>'completed')::boolean) ON CONFLICT DO NOTHING;
      WHEN 'edit_deadline' THEN
        UPDATE public.mobile_home_deadlines SET revision = v_revision,
          title = v_value->>'title', course = v_value->>'course',
          due_date = (v_value->>'due_date')::date, due_at = (v_value->>'due_at')::timestamptz,
          completed = (v_value->>'completed')::boolean
        WHERE user_id = v_user AND id = v_id;
      WHEN 'delete_deadline' THEN
        DELETE FROM public.mobile_home_deadlines WHERE user_id = v_user AND id = v_id;
    END CASE;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 1 THEN
      RETURN jsonb_build_object('status', 'conflict', 'revision', v_revision - 1);
    END IF;
  ELSIF p_change->>'type' IS DISTINCT FROM 'noop' THEN
    RAISE EXCEPTION 'Unknown Home change' USING ERRCODE = '22023';
  END IF;

  UPDATE public.mobile_home_layouts SET revision = v_revision WHERE user_id = v_user;
  INSERT INTO public.mobile_home_operation_receipts(user_id, operation_id, intent_hash, revision)
    VALUES (v_user, p_operation_id, v_intent_hash, v_revision);

  RETURN jsonb_build_object('status', 'accepted', 'revision', v_revision);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_mobile_home(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_mobile_home(uuid, bigint, uuid, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_mobile_home(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_mobile_home(uuid, bigint, uuid, jsonb, jsonb) TO authenticated;

COMMIT;
