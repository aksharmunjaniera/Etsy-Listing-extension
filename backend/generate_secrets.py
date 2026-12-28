import secrets,base64
# Run locally. Save these secrets directly in Railway Variables and a safe password manager.
# Never post the values in chat or commit them to a repository.
print("ERA_ACCESS_KEY="+secrets.token_urlsafe(32))
print("ERA_TOKEN_KEY="+base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())
