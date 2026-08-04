import ky from "ky";

export const fileApi = ky.create({ prefix: "/file-api", retry: 1 });
