-- usado só nos testes de ponta a ponta (chamadas HTTP de dentro do banco)
create extension if not exists pg_net with schema extensions;
