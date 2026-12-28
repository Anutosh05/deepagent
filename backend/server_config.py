"""Network defaults and browser request validation for the lab server."""

from ipaddress import ip_address, ip_network
import os
import socket
from urllib.parse import urlsplit

HOST = "0.0.0.0"
PORT = 7986
PRIVATE_NETWORKS = tuple(ip_network(network) for network in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8", "::1/128", "fc00::/7", "fe80::/10",
))


def hosting_ipv4_addresses() -> tuple[str, ...]:
    """Discover addresses on the machine running the server, route preferred first."""
    candidates = []
    try:
        # UDP connect selects the route without sending application data.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 80))
            candidates.append(sock.getsockname()[0])
    except OSError:
        pass
    try:
        candidates.extend(item[4][0] for item in socket.getaddrinfo(
            socket.gethostname(), None, socket.AF_INET, socket.SOCK_STREAM))
    except OSError:
        pass
    return tuple(dict.fromkeys(address for address in candidates
                               if not ip_address(address).is_loopback
                               and not ip_address(address).is_unspecified))


def configured_host_ips() -> set[str]:
    """Allow explicit IPs for hosts reached through NAT, when needed."""
    addresses = set(hosting_ipv4_addresses())
    for value in os.environ.get("LAB_ALLOWED_HOST_IPS", "").split(","):
        try:
            addresses.add(str(ip_address(value.strip())))
        except ValueError:
            continue
    return addresses


HOST_IPS = configured_host_ips()


def trusted_host(authority: str) -> bool:
    """Accept localhost and private IP literals, avoiding DNS rebinding."""
    try:
        parsed = urlsplit("//" + authority)
        if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            return False
        _ = parsed.port
        host = parsed.hostname
        if host == "localhost":
            return True
        address = ip_address(host or "")
        return str(address) in HOST_IPS or any(
            address.version == network.version and address in network for network in PRIVATE_NETWORKS)
    except ValueError:
        return False


def same_origin(origin: str, authority: str) -> bool:
    try:
        parsed = urlsplit(origin)
        return (parsed.scheme == "http" and parsed.netloc.lower() == authority.lower()
                and not parsed.path and not parsed.query and not parsed.fragment)
    except ValueError:
        return False
