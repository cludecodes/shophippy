-- Gumroad payment ledger (one-time products, Ping-based reconciliation).
-- Buyer payment details are never stored: only the identifiers and amounts
-- Gumroad sends in its Ping, plus attribution params we supplied at checkout.

CREATE TABLE IF NOT EXISTS public.gumroad_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_request_id uuid REFERENCES public.quote_requests(id) ON DELETE SET NULL,
  sale_id text NOT NULL CHECK (char_length(sale_id) BETWEEN 1 AND 200),
  subscription_id text,
  product_id text,
  permalink text,
  buyer_email text,
  price_cents bigint,
  currency text,
  status text NOT NULL DEFAULT 'paid'
    CHECK (status IN ('paid', 'refunded', 'chargebacked', 'cancelled')),
  url_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS gumroad_payments_sale_id_key
  ON public.gumroad_payments(sale_id);

CREATE INDEX IF NOT EXISTS gumroad_payments_request_idx
  ON public.gumroad_payments(quote_request_id);

REVOKE ALL ON TABLE public.gumroad_payments FROM PUBLIC;
