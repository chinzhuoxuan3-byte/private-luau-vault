import { createGateway } from "../gateway-core.js";

const handler = createGateway();

export default {
  fetch(request: Request) {
    return handler(request);
  },
};
