# SwapNexus AI — demand model improvement

The forecast service predicts expected requested swaps per 15-minute interval for
the ten synthetic demonstration stations. It selects a model on chronological
validation, rather than assuming Random Forest is the best model.

## Reproduce locally

From the repository's `ml-service` directory, with Python 3.12:

```sh
python -m venv .venv
# Activate .venv (Windows CMD: .venv\Scripts\activate; Unix: source .venv/bin/activate)
python -m pip install -r requirements.txt
python generate_data.py
python train.py
python -m unittest discover -s tests -v
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

Regenerate and retrain after pulling these changes. Training saves
`models/demand_model.joblib` and `models/evaluation.json`; generated models and data
are gitignored and should not be committed. Only load joblib files you trust.
Existing saved artifacts remain readable, but do not contain the new evaluation
metadata. The API contract remains compatible; `GET /metrics` adds optional
`evaluation` metadata. The frontend displays the selected model and the candidate
validation errors, with a separate held-out comparison to the original forest.

## Evaluation methodology

The seeded synthetic generator produces 86,400 rows for 10 stations over 90
days. All stations on a given day remain in the same chronological split.
Two expanding-window validation folds train on the first 54 and 63 days,
respectively, and each validates on the next nine days. The last 18 days
(2026-11-12 through 2026-11-29, 17,280 rows) are not used for fitting during
selection or choosing hyperparameters.

Seven candidates: historical station/slot/weekend mean (with training global
mean fallback), original Random Forest, two tuned depth/minimum-leaf forests,
and three L2-regularized Poisson regressions. Poisson models use six pairs of
cyclic sine/cosine time features, station identity and a weekend indicator.
These calendar features are available at inference and do not use future
observations. Select the lowest mean validation MAE; refit the winner on all
first 72 days, then evaluate it and the original baselines on the held-out
period. No model is chosen based on holdout results.

## Reproduced results

Recorded with Python 3.12, scikit-learn 1.8.0, NumPy 2.3.5, pandas 2.2.3.
Individual scores can vary slightly across library versions and environments.

| Model | Expanding-window validation MAE |
| --- | ---: |
| Periodic Poisson (alpha 0.0001) — selected | 2.0438 |
| Periodic Poisson (alpha 0.001) | 2.0438 |
| Periodic Poisson (alpha 0.01) | 2.0440 |
| Random Forest (depth 16, leaf 30) | 2.0728 |
| Historical average | 2.0767 |
| Random Forest (original) | 2.1028 |
| Random Forest (depth 10, leaf 20) | 2.1597 |

The first two validation scores are very close; selection uses full precision.

| Model | Held-out MAE ↓ | RMSE ↓ | R² ↑ |
| --- | ---: | ---: | ---: |
| Original Random Forest | 2.0923 | 2.7934 | 0.7756 |
| Historical average | 2.0589 | 2.7451 | 0.7833 |
| Selected Periodic Poisson | 2.0309 | 2.7069 | 0.7893 |

The selected model reduces MAE by approximately 2.93% versus the original
forest and 1.36% versus the historical average. MAE and RMSE are in swaps per
15-minute interval. These are synthetic holdout results, not proof of accuracy
at real stations. The generator uses deliberately regular daily/weekend
patterns, and no live demand measurements, weather or special events are used.
More data and independent future validation are required for real deployment.
