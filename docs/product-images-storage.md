# Armazenamento de imagens dos produtos

As imagens enviadas pelo painel administrativo são armazenadas na tabela `product_images` do banco MySQL/TiDB. O servidor não precisa gravar os novos arquivos no disco local.

## Ativar no banco existente

1. Faça um backup do banco.
2. Abra o console SQL do banco usado pela aplicação.
3. Execute o conteúdo de `database/migrations/20261228_product_images.sql`.
4. Aguarde o deploy do commit que adiciona a rota `/api/images/:id`.
5. Faça um upload de teste pelo painel e confirme que a imagem aparece no cardápio.

A aplicação **não executa essa migration automaticamente**. Antes de aplicá-la, confirme que o banco selecionado é o mesmo configurado em `DB_NAME` no serviço.

## Limites e compatibilidade

- Formatos aceitos: JPEG, PNG e WEBP.
- Tamanho máximo por arquivo: 5 MiB.
- O identificador da imagem é aleatório e não revela dados do produto.
- O endpoint de leitura é público para permitir a exibição no cardápio.
- Imagens existentes com caminhos `/assets/`, `/uploads/` ou URLs HTTPS continuam compatíveis.
- O consumo de armazenamento e tráfego passa a contar no plano do banco. O armazenamento em banco não elimina limites do plano gratuito; acompanhe o uso no painel do provedor.

A tabela também está documentada em `database/schema.sql` para instalações novas.
