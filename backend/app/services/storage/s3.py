from contextlib import contextmanager
from pathlib import Path
import tempfile
from typing import Iterator

import boto3
from botocore.exceptions import ClientError

from app.services.storage.base import StorageBackend


class S3StorageBackend(StorageBackend):
    def __init__(
        self,
        bucket_name: str,
        endpoint_url: str = "",
        region_name: str = "auto",
        access_key_id: str = "",
        secret_access_key: str = "",
    ):
        self.bucket_name = bucket_name
        client_kwargs: dict = {"region_name": region_name or "auto"}
        if endpoint_url:
            client_kwargs["endpoint_url"] = endpoint_url
        if access_key_id and secret_access_key:
            client_kwargs["aws_access_key_id"] = access_key_id
            client_kwargs["aws_secret_access_key"] = secret_access_key
        self.client = boto3.client("s3", **client_kwargs)

    def save_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        self.client.put_object(
            Bucket=self.bucket_name,
            Key=key,
            Body=data,
            ContentType=content_type,
        )
        return key

    def read_bytes(self, key: str) -> bytes:
        response = self.client.get_object(Bucket=self.bucket_name, Key=key)
        return response["Body"].read()

    def delete_object(self, key: str) -> None:
        if not key:
            return
        self.client.delete_object(Bucket=self.bucket_name, Key=key)

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket_name, Key=key)
            return True
        except ClientError:
            return False

    @contextmanager
    def local_file_path(self, key: str, suffix: str = "") -> Iterator[Path]:
        data = self.read_bytes(key)
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
            tmp.write(data)
            tmp.flush()
            yield Path(tmp.name)
