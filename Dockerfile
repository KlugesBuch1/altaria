FROM node:22-alpine
WORKDIR /app
COPY package.json server.js m4a.js ./
COPY public ./public
RUN mkdir data && chown node:node data
VOLUME /app/data
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
