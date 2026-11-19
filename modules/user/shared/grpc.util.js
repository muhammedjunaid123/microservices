
export const grpcCall = (method, request) => {
  return new Promise((resolve, reject) => {
    method(request, (error, response) => {
      if (error) return reject(error);

      resolve(response);
    });
  });
};
