# Model library

Open **Models** to save the current model settings under a reusable name.
Choose a saved model and select **Use model in agent** to copy its settings
to the current configuration. Enter the API key again in Configure when needed.

The direct model test sends the current configuration and prompt to the
provider and may incur charges. Profiles are stored locally in
`data/model_profiles.sqlite` and do not contain provider API keys. Agent
profiles retain a copy of model settings. Editing a model profile does not
change existing agents.

Search and filter profiles by provider. Export, import or duplicate profiles
from the Models page. The direct test uses the selected profile when one is
selected and otherwise uses the current configuration. A matching provider key
must be supplied in the current configuration for key-based authentication.
