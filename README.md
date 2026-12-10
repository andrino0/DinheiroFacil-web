# Dinheiro Fácil Web (PWA)

Versão web instalável do Dinheiro Fácil, separada do APK Android e do site de divulgação.

## Publicação
O GitHub Actions gera a pasta `dist` com Vite e publica no GitHub Pages.
Execute o workflow **Publicar Dinheiro Fácil Web (PWA)** em Actions > Run workflow.

## Endereço previsto
https://andrino0.github.io/DinheiroFacil-web/

## Instalação no iPhone
Abra o endereço acima no Safari, toque em Compartilhar e escolha **Adicionar à Tela de Início**. O Chrome no iPhone não oferece o mesmo fluxo de instalação PWA.

## Supabase Auth
O retorno de login/cadastro usa automaticamente o endereço atual do PWA. No painel Supabase, inclua este endereço em Authentication > URL Configuration > Redirect URLs:
`https://andrino0.github.io/DinheiroFacil-web/`

A chave incluída no frontend é uma chave publicável do Supabase; nunca incluir service_role ou segredos administrativos em aplicações web.

## Escopo
Este repositório publica somente a versão web. Não altera nem substitui o APK Android.
