FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node package.json ./
COPY --chown=node:node src/ ./src/
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 8000
CMD ["node", "src/index.js"]
