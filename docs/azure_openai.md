# Azure OpenAI setup

Install dependencies with the project interpreter:

    .\.venv\Scripts\python.exe -m pip install -r requirements.txt

Select **Add model** in the top bar, then Azure OpenAI. Enter the resource root
(for example `https://my-resource.openai.azure.com`), the deployment name
and the resource API key. Select Azure v1 for the current API. For a
deployment requiring a dated API, select Dated API and enter its version.
Save and optionally test the model. Select its name in Configure and build
the agent after changing settings.

The deployment name is the name you assigned in Azure Foundry and may differ
from the underlying model ID. Leave custom temperature off for models that
do not support it. Select a deployment that supports tool calling.

The v1 path uses LangChain ChatOpenAI with the Azure /openai/v1/ base URL
and Chat Completions. The dated path uses AzureChatOpenAI. Keys are held
in host-protected storage. The lab accepts Azure resource hostnames and HTTPS only.
Custom gateway endpoints are not configured in this UI.

For keyless access, select Microsoft Entra ID. On a development machine,
sign in with `az login` before starting the backend. DefaultAzureCredential
uses the backend process's available Azure credentials. Your identity needs
an appropriate Azure OpenAI inference role, such as Cognitive Services
OpenAI User, on the resource.

References

- https://docs.langchain.com/oss/python/integrations/chat/azure_chat_openai
- https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle

Azure requests may incur charges. Live verification requires your own
deployment and key. Scripted mode remains available without credentials.
