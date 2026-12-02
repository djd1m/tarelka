## Context

Официальный MCP предоставляет catalog tools и отдельную ссылку корзины без оплаты.
## Goals

Заказать обнаруженные названия с явной проверкой конкретных товаров пользователем.
## Decisions

ADR-001: backend MCP с временными session-bound immutable quote, no LLM и no profile.
## Risks

Смена ассортимента/цены, кванты развеса, чужой или устаревший скан, дубли внешней операции.
## Verification

Транспортные unit, PostgreSQL ownership/state tests, UI проверки, живой MCP smoke.
