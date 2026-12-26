-- ============================================================================
-- TilbudsMaskinen — hva fakturaen gjelder, og hvordan kunden når firmaet
--
-- Kjøres manuelt i Supabase Dashboard > SQL Editor FØR koden som bruker
-- kolonnene legges ut. Trygg å kjøre om igjen. Legger bare til tomme kolonner;
-- ingen eksisterende rad endres.
--
--   invoices.beskrivelse — tekst om arbeid, sted og tidspunkt. Kopi fra
--                          tilbudet, slik at en sendt faktura står urørt om
--                          tilbudet endres senere.
--   firma.telefon/epost  — kontaktlinjen kunden ser på tilbud og faktura.
-- ============================================================================

alter table public.invoices add column if not exists beskrivelse text;
alter table public.firma add column if not exists telefon text;
alter table public.firma add column if not exists epost text;

-- PostgREST må lese skjemaet på nytt, ellers avviser API-et de nye kolonnene.
notify pgrst, 'reload schema';
