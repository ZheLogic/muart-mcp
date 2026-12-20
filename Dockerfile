FROM node:22-alpine

WORKDIR /app
COPY package.json server.json ./
COPY bin ./bin
COPY src ./src

RUN chmod +x ./bin/muart-mcp.mjs

ENTRYPOINT ["node", "./bin/muart-mcp.mjs"]
