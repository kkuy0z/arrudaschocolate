USE arrudas_chocolates;

-- MIGRAÇÃO LEGADA DESATIVADA.
-- Esta versão antiga reativava o Mercado Pago e não deve alterar o banco.
-- A migração correta e preservadora está em:
-- database/migrations/20261224_nubank_pix_manual_confirmation.sql
-- Este arquivo permanece apenas para compatibilidade com referências antigas.
SELECT 'Migração legada ignorada. Execute a migração Nubank Pix manual_confirmation.' AS migration_notice;
