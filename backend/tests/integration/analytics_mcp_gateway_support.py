"""Opt-in local gateway check using existing NGINX and the real MCP app.

Only task-owned synthetic fixtures, loopback listeners and disposable test TLS.
No production configuration, credentials, image builds or dependency installs.
"""

from __future__ import annotations

import asyncio
import ipaddress
import re
import socket
import ssl
import subprocess
import sys
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from starlette.applications import Starlette
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

IMAGE = "nginxinc/nginx-unprivileged:1.29.8-alpine"


@dataclass
class HeldRequests:
    release: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)
    entered: int = 0
    container_name: str = ""


def _test_certificates(path: Path) -> ssl.SSLContext:
    now = datetime.now(UTC)
    ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    ca_name = x509.Name(
        [x509.NameAttribute(NameOID.COMMON_NAME, "CLSEN disposable MCP test CA")]
    )
    ca = (
        x509.CertificateBuilder()
        .subject_name(ca_name)
        .issuer_name(ca_name)
        .public_key(ca_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key()),
            critical=False,
        )
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()),
            critical=False,
        )
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=True,
                crl_sign=True,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .sign(ca_key, hashes.SHA256())
    )
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    cert = (
        x509.CertificateBuilder()
        .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")]))
        .issuer_name(ca_name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(days=1))
        .add_extension(
            x509.SubjectAlternativeName(
                [
                    x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                    x509.DNSName("localhost"),
                ]
            ),
            critical=False,
        )
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False
        )
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()),
            critical=False,
        )
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=False,
                key_encipherment=True,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False
        )
        .sign(ca_key, hashes.SHA256())
    )
    (path / "ca.pem").write_bytes(ca.public_bytes(serialization.Encoding.PEM))
    (path / "tls-certificate.pem").write_bytes(
        cert.public_bytes(serialization.Encoding.PEM)
    )
    (path / "tls-private-key.pem").write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    return ssl.create_default_context(cafile=str(path / "ca.pem"))


@contextmanager
def local_https_gateway(
    app: Starlette, path: Path, *, base_config: Path | None = None
) -> Iterator[tuple[str, ssl.SSLContext, HeldRequests]]:
    """Use the task proxy configuration with a local upstream address and port."""
    source = Path(__file__).resolve().parents[3]
    path.mkdir(parents=True, exist_ok=True)
    context = _test_certificates(path)
    held = HeldRequests()

    class HoldForSaturation(BaseHTTPMiddleware):
        async def dispatch(
            self, request: Request, call_next: RequestResponseEndpoint
        ) -> Response:
            if (
                request.url.path == "/mcp"
                and request.headers.get("x-clsen-test-hold") == "1"
            ):
                with held.lock:
                    held.entered += 1
                if not await asyncio.to_thread(held.release.wait, 15):
                    raise RuntimeError("gateway test did not release its own requests")
            return await call_next(request)

    app.add_middleware(HoldForSaturation)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    upstream_port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
    thread = threading.Thread(target=lambda: server.run(sockets=[sock]), daemon=True)
    thread.start()
    name = "clsen-mcp-gateway-test-" + uuid4().hex[:12]
    container_started = False
    try:
        deadline = time.monotonic() + 10
        while not server.started and thread.is_alive() and time.monotonic() < deadline:
            time.sleep(0.02)
        assert server.started, "local MCP listener did not start"
        route = (source / "ops/nginx/analytics-mcp-location.conf").read_text(
            encoding="utf-8"
        )
        assert route.count("http://analytics-mcp:24390") == 1
        config = base_config or source / "ops/nginx/default.conf"
        if sys.platform == "linux":
            # Hosted Linux shares loopback with a host-network container.
            # Bind TLS to an ephemeral loopback port instead of exposing 8443.
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                gateway_port = probe.getsockname()[1]
            contents = config.read_text(encoding="utf-8")
            assert contents.count("listen 8443 ssl;") == 1
            config = path / "loopback-nginx.conf"
            config.write_text(
                contents.replace(
                    "listen 8443 ssl;", f"listen 127.0.0.1:{gateway_port} ssl;"
                ),
                encoding="utf-8",
            )
            network = ["--network", "host"]
            host = "127.0.0.1"
            published = f"127.0.0.1:{gateway_port}"
        else:
            # Docker Desktop advertises an unreachable IPv6 host gateway on
            # this IPv4-only test hop. Resolve only its A record.
            dns = subprocess.run(
                [
                    "docker",
                    "run",
                    "--rm",
                    "--pull=never",
                    "--read-only",
                    "--cap-drop",
                    "ALL",
                    "--entrypoint",
                    "nslookup",
                    IMAGE,
                    "-type=A",
                    "host.docker.internal",
                ],
                capture_output=True,
                text=True,
                check=True,
                timeout=10,
            ).stdout
            addresses = re.findall(
                r"Address:\s*(\d+\.\d+\.\d+\.\d+)\s*$",
                dns.partition("Name:")[2],
                flags=re.M,
            )
            assert len(set(addresses)) == 1, (
                "test requires one Docker Desktop IPv4 gateway"
            )
            host = str(ipaddress.IPv4Address(addresses[0]))
            network = ["--publish", "127.0.0.1::8443"]
        (path / "route.conf").write_text(
            route.replace(
                "http://analytics-mcp:24390",
                f"http://{host}:{upstream_port}",
            ),
            encoding="utf-8",
        )
        command = [
            "docker",
            "run",
            "--detach",
            "--rm",
            "--pull=never",
            "--name",
            name,
            *network,
            "--read-only",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges:true",
            "--tmpfs",
            "/tmp:size=16m,mode=1777",
            "--add-host",
            "backend:127.0.0.1",
            "--add-host",
            "frontend:127.0.0.1",
        ]
        mounts = {
            config: "/etc/nginx/conf.d/default.conf",
            source / "ops/nginx/proxy_params": "/etc/nginx/proxy_params",
            source / "ops/nginx/analytics-mcp-http.conf": (
                "/etc/nginx/analytics-mcp-http/limits.conf"
            ),
            path / "route.conf": "/etc/nginx/analytics-mcp-location/route.conf",
            path / "tls-certificate.pem": "/etc/nginx/tls/tls-certificate.pem",
            path / "tls-private-key.pem": "/etc/nginx/tls/tls-private-key.pem",
        }
        for local, remote in mounts.items():
            command.extend(
                ["--mount", f"type=bind,source={local},target={remote},readonly"]
            )
        command.extend(["--entrypoint", "nginx", IMAGE, "-g", "daemon off;"])
        subprocess.run(command, check=True, capture_output=True, text=True, timeout=20)
        container_started = True
        held.container_name = name
        if sys.platform != "linux":
            published = subprocess.run(
                ["docker", "port", name, "8443"],
                check=True,
                capture_output=True,
                text=True,
                timeout=10,
            ).stdout.strip()
        assert published.startswith("127.0.0.1:"), "gateway must remain loopback-only"
        # The test MCP app accepts loopback Hosts; production uses its exact Host.
        yield f"https://{published}/mcp", context, held
    finally:
        held.release.set()
        if container_started:
            logs = subprocess.run(
                ["docker", "logs", name], capture_output=True, text=True, timeout=10
            )
            (path / "nginx.log").write_text(logs.stdout + logs.stderr, encoding="utf-8")
            stopped = subprocess.run(
                ["docker", "stop", "--time", "5", name],
                capture_output=True,
                text=True,
                timeout=15,
            )
            assert stopped.returncode == 0, (
                "task gateway did not stop; retain its name for diagnosis"
            )
        server.should_exit = True
        thread.join(10)
        sock.close()
        assert not thread.is_alive(), "task MCP listener did not stop"
