import ky from "ky";

export const fileApi = ky.create({ prefix: "http://localhost:20080/file-api", retry: 1 });
