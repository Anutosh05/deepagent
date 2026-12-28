# Model library

Select **Add model** in the top bar to open the model management window. Choose
Scripted, Gemini or Azure OpenAI and enter a unique name and the provider
settings. Azure supports API keys and Microsoft Entra ID. Save the model to
make its name available in the agent's **Saved model** selector.

Use **Test model** with a prompt to send a direct request. Live provider tests
may incur charges. When editing a saved model, the stored key is reused if the
provider, authentication type and endpoint remain the same. Enter a new key
when changing those settings.

Agent profiles store the model ID. The backend loads the corresponding model
settings when the agent is built. After editing a model, rebuild the agent to
use the new settings. A model referenced by a saved agent cannot be deleted
until that agent selects another model.

Model settings and protected credentials are stored in
`data/model_profiles.sqlite` on the hosting machine. Windows uses DPAPI under
the account running the backend. On other operating systems, set
`LAB_MODEL_ENCRYPTION_KEY` to a Fernet key before saving or using stored API
keys. Generate one with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
Keep that key outside the repository and back it up securely.

API keys are never returned to the browser. DPAPI-protected credentials require
the original Windows account and machine. Existing model profiles created
before credential storage was added may need their keys entered again.
The dashboard has no login, so restrict access to trusted users on your network.
