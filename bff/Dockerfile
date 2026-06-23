# bff/Dockerfile
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY bff /app/bff
COPY tests /app/tests

ENV PYTHONPATH=/app

EXPOSE 8124
CMD ["uvicorn", "bff.main:app", "--host", "0.0.0.0", "--port", "8124"]