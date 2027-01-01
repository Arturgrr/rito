import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadBucketCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { CircuitBreaker, retry } from "@rito/module-kit";
import { assertObjectKey, type FileStorage } from "./storage-provider.ts";

const UPLOAD_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 15_000;

export interface S3Options {
	endpoint: string | undefined;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
}

/** O que usamos do cliente da AWS. O teste entrega um falso. */
export type S3Sender = Pick<S3Client, "send">;

export function createS3Client(options: S3Options): S3Client {
	return new S3Client({
		region: options.region,
		...(options.endpoint
			? { endpoint: options.endpoint, forcePathStyle: true }
			: {}),
		credentials: {
			accessKeyId: options.accessKeyId,
			secretAccessKey: options.secretAccessKey,
		},
		// MinIO, R2 e outros compatíveis recusam a soma de verificação que a AWS passou a mandar sempre.
		requestChecksumCalculation: "WHEN_REQUIRED",
		responseChecksumValidation: "WHEN_REQUIRED",
		requestHandler: { connectionTimeout: 5_000, socketTimeout: 30_000 },
	});
}

export function createS3Storage(client: S3Sender, bucket: string): FileStorage {
	const breaker = new CircuitBreaker({
		service: "O armazenamento de arquivos",
	});
	const timeout = (ms: number) => ({ abortSignal: AbortSignal.timeout(ms) });
	return {
		async put(key, object) {
			const target = { Bucket: bucket, Key: assertObjectKey(key) };
			// O SDK não repete envio em fluxo: cada tentativa precisa abrir o arquivo de novo.
			await retry(
				() =>
					breaker.run(() =>
						client.send(
							new PutObjectCommand({
								...target,
								Body: createReadStream(object.path),
								ContentLength: object.size,
								ContentType: object.mediaType,
							}),
							timeout(UPLOAD_TIMEOUT_MS),
						),
					),
				{
					attempts: 3,
					baseDelayMs: 300,
					shouldRetry: () => !breaker.isOpen,
				},
			);
		},
		async get(key) {
			const { Body } = await breaker.run(() =>
				client.send(
					new GetObjectCommand({ Bucket: bucket, Key: assertObjectKey(key) }),
				),
			);
			if (!(Body instanceof Readable))
				throw new Error("Resposta sem conteúdo.");
			return Body;
		},
		async delete(key) {
			await breaker.run(() =>
				client.send(
					new DeleteObjectCommand({
						Bucket: bucket,
						Key: assertObjectKey(key),
					}),
					timeout(REQUEST_TIMEOUT_MS),
				),
			);
		},
		async check() {
			await breaker.run(() =>
				client.send(
					new HeadBucketCommand({ Bucket: bucket }),
					timeout(REQUEST_TIMEOUT_MS),
				),
			);
		},
	};
}
