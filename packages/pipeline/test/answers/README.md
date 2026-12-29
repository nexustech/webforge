# Components an AI wrote

Answers from the trial of 29 Dec 2026 ([#3016](https://github.com/nexustech/webforge/issues/3016), `docs/reviews/`), as the models wrote them. Kept as text, so nothing here formats or type-checks them. `trialAnswer(name)` in `@webforge/pipeline/testing` reads one; the check of a component (#2166) is tested with them.

| File                                              | Written by                         | What the check says                     |
| ------------------------------------------------- | ---------------------------------- | --------------------------------------- |
| `weddings`, `carousel`, `tabs`, `larger-pictures` | Sonnet, first try (05, 13, 14, 15) | Nothing                                 |
| `table`                                           | Haiku, first try (02)              | Nothing                                 |
| `progress`                                        | Sonnet, second try (10)            | `<progress>` is taken out               |
| `tabindex`                                        | Sonnet, first try (17)             | `tabindex` is taken out                 |
| `progress-put-right`, `tabindex-put-right`        | Sonnet, told what was taken out    | Nothing                                 |
| `note`                                            | Sonnet, first try (02)             | The field name `note` is Webforge's own |
