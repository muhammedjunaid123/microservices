import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PROTO_PATH = path.resolve(__dirname, "user.proto");

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});

const proto = grpc.loadPackageDefinition(packageDefinition);

export function startUserGrpcServer(userService, logger) {
  const server = new grpc.Server();

  server.addService(proto.user.UserService.service, {
    createUser: async (call, callback) => {
      try {
        const user = await userService.createUser(call.request, {});

        callback(null, user);
      } catch (error) {
        logger.error({
          err: error,
          msg: "Credential verification failed",
        });
        callback({
          code: grpc.status.INTERNAL,
          message: "Unable to create user",
        });
      }
    },

    verifyCredentials: async (call, callback) => {
      try {
        const result = await userService.verifyCredentials(
          call.request.email,
          call.request.password,
        );
        if (!result) {
          return callback({
            code: grpc.status.NOT_FOUND,
            message: "User not found",
          });
        }
        callback(null, result);
      } catch (error) {
        logger.error({
          err: error,
          msg: "Credential verification failed",
        });
        callback({
          code: grpc.status.INTERNAL,
          message: "Credential verification failed",
        });
      }
    },
    GetNamesByIds: async (call, callback) => {
      try {
        logger.info(
          {
            method: "GetNamesByIds",
            request: call.request,
          },
          "Incoming gRPC request",
        );
        const result = await userService.getNamesByIds(call.request.ids);

        callback(null, { users: Object.fromEntries(result) });
      } catch (error) {
        logger.error({
          err: error,
          msg: "Credential verification failed",
        });
        callback({
          code: grpc.status.INTERNAL,
          message: "Credential verification failed",
        });
      }
    },
    Exists: async (call, callback) => {
      try {
        logger.info(
          {
            method: "GetNamesByIds",
            request: call.request,
          },
          "Incoming gRPC request",
        );
        const exists = await userService.exists(call.request.id);

        callback(null, { exists });
      } catch (error) {
        logger.error({
          err: error,
          msg: "Credential verification failed",
        });
        callback({
          code: grpc.status.INTERNAL,
          message: "Credential verification failed",
        });
      }
    },
  });

  server.bindAsync(
    "0.0.0.0:50051",
    grpc.ServerCredentials.createInsecure(),
    (error, port) => {
      if (error) throw error;

      console.log(`User gRPC running on port ${port}`);
    },
  );

  return server;
}
