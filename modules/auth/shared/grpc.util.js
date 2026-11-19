import { AppError } from "./errors.js";

export const grpcCall = (method, request) => {
  return new Promise((resolve, reject) => {
    method(request, (error, response) => {
      if (error) return reject(new AppError(400, "ERROR", error.message));

      resolve(response);
    });
  });
};
