FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 \
    OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=2
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --create-home --uid 10001 swapnexus && chown swapnexus:swapnexus /app
COPY --chown=swapnexus:swapnexus generate_data.py train.py forecasting.py features.py main.py ./
USER swapnexus
# The source dataset is synthetic and regenerated from its fixed seed.
# Train during image creation, not on every container start.
RUN python generate_data.py && python train.py
EXPOSE 8001
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001"]
