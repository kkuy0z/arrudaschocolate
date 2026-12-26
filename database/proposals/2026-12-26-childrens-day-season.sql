-- Arruda's Chocolates — habilita Dia das Crianças na configuração sazonal existente.
-- Executar MANUALMENTE somente após revisar e confirmar o schema atual.
-- Este arquivo NÃO é executado pelo backend nem pelo processo de deploy.
-- Não cria tabelas e não altera dados de pedidos ou pagamentos.

ALTER TABLE seasonal_settings
  MODIFY COLUMN forced_season ENUM(
    'padrao',
    'pascoa',
    'dia_das_maes',
    'dia_dos_namorados',
    'dia_dos_pais',
    'dia_das_criancas',
    'natal'
  ) NOT NULL DEFAULT 'padrao';

ALTER TABLE seasonal_windows
  MODIFY COLUMN season ENUM(
    'pascoa',
    'dia_das_maes',
    'dia_dos_namorados',
    'dia_dos_pais',
    'dia_das_criancas',
    'natal'
  ) NOT NULL;
