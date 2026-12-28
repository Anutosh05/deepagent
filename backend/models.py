from uuid import uuid4

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_google_genai import ChatGoogleGenerativeAI
from backend.scenarios import SCENARIOS

class ScriptedChatModel(BaseChatModel):
    """Replay a tool sequence to exercise the real agent runtime without API charges."""
    scenario: str = "basic"

    @property
    def _llm_type(self):
        return "lab-scripted"

    def bind_tools(self, tools, **kwargs):
        names = [(t.get("function", {}).get("name", "") if isinstance(t, dict)
                  else getattr(t, "name", None) or getattr(t, "__name__", "")) for t in tools]
        return self.bind(lab_tools=names, **kwargs)

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        names = kwargs.get("lab_tools", [])
        # Count tool results since the latest user input. Each step is a real tool call.
        start = max((i for i, m in enumerate(messages) if isinstance(m, HumanMessage)), default=-1)
        index = sum(m.type == "tool" for m in messages[start + 1:])
        steps = SCENARIOS.get(self.scenario, [])
        if "OrderReport" in names and not any(m.type == "tool" for m in messages[start + 1:]):
            answer = AIMessage(content="", tool_calls=[{"name": "OrderReport",
                "args": {"order_id": "ORD-100", "status": "processing", "explanation": "Sample report"},
                "id": "report-1", "type": "tool_call"}])
        elif self.scenario == "parallel" and index == 0 and "calculate" in names:
            # One model message can contain multiple tool calls.
            answer = AIMessage(content="", tool_calls=[
                {"name": name, "args": args, "id": f"parallel-{i}", "type": "tool_call"}
                for i, (name, args) in enumerate(steps)])
        elif index < len(steps) and steps[index][0] in names:
            name, args = steps[index]
            if name == "fail_once":
                # New for each execution, stable across retries of this call.
                args = {**args, "key": f"{args['key']}-{uuid4().hex}"}
            answer = AIMessage(content="", tool_calls=[{"name": name, "args": args,
                "id": f"lab-call-{uuid4().hex}", "type": "tool_call"}])
        elif self.scenario == "memory":
            loaded = any("/reference/AGENTS.md" in m.text for m in messages if m.type == "system")
            answer = AIMessage(content="Loaded /reference/AGENTS.md into the model's system prompt."
                               if loaded else "No memory loaded. Check the memory setting and /reference/AGENTS.md.")
        elif not steps and isinstance(messages[-1], HumanMessage) and "calculate" in names and messages and "calculat" in str(messages[-1].content).lower():
            answer = AIMessage(content="", tool_calls=[{"name": "calculate", "args": {"a":12,"b":8},
                "id":"lab-call-calc", "type":"tool_call"}])
        elif not steps and isinstance(messages[-1], HumanMessage) and "get_order" in names and messages and "order" in str(messages[-1].content).lower():
            answer = AIMessage(content="", tool_calls=[{"name":"get_order", "args":{"order_id":"ORD-100"},
                "id":"lab-call-order", "type":"tool_call"}])
        else:
            results = [m for m in messages[start + 1:] if m.type == "tool"]
            if results:
                lines = [f"{getattr(m, 'name', None) or 'Tool'}: {str(m.content)[:600]}" for m in results]
                answer = AIMessage(content="Results\n" + "\n".join(lines))
            elif self.scenario == "basic":
                answer = AIMessage(content="Hello! I am the Deep Agents lab assistant. I can demonstrate the tools and capabilities enabled in this workspace.")
            else:
                answer = AIMessage(content="The scripted scenario finished without a tool result. Check the enabled tools and timeline.")
        return ChatResult(generations=[ChatGeneration(message=answer)])

def azure_base_endpoint(value: str) -> str:
    """Validate an Azure resource root before sending a credential to it."""
    from urllib.parse import urlsplit
    parsed = urlsplit(value.strip())
    suffixes = (".openai.azure.com", ".services.ai.azure.com",
                ".openai.azure.us", ".openai.azure.cn")
    host = (parsed.hostname or "").lower()
    if (parsed.scheme != "https" or not any(host.endswith(s) for s in suffixes)
            or parsed.username or parsed.password or parsed.port
            or parsed.query or parsed.fragment or parsed.path not in ("", "/")):
        raise ValueError("Enter an HTTPS Azure resource root, such as https://my-resource.openai.azure.com")
    return f"https://{host}"


def create_azure_model(config):
    if not config.azure_deployment.strip() or (config.azure_auth == "key" and not config.api_key):
        raise ValueError("Azure deployment and authentication are required.")
    endpoint = azure_base_endpoint(config.azure_endpoint)
    if config.azure_api_style == "dated" and not config.azure_api_version.strip():
        raise ValueError("A dated API version is required for the legacy endpoint.")
    from langchain_openai import ChatOpenAI, AzureChatOpenAI
    common = {"max_tokens": config.max_tokens, "timeout": 60, "max_retries": 2,
              "temperature": config.temperature if config.azure_send_temperature else None}
    if config.azure_auth == "entra":
        from azure.identity import DefaultAzureCredential, get_bearer_token_provider
        provider = get_bearer_token_provider(DefaultAzureCredential(),
            "https://cognitiveservices.azure.com/.default")
        common["api_key" if config.azure_api_style == "v1" else "azure_ad_token_provider"] = provider
    else:
        common["api_key"] = config.api_key.get_secret_value()
    if config.azure_api_style == "v1":
        return ChatOpenAI(model=config.azure_deployment.strip(),
                          base_url=endpoint + "/openai/v1/",
                          use_responses_api=False, **common)
    return AzureChatOpenAI(azure_endpoint=endpoint,
        azure_deployment=config.azure_deployment.strip(),
        api_version=config.azure_api_version.strip(), **common)


def create_model(config):
    if config.mode == "scripted":
        return ScriptedChatModel(scenario=config.scenario)
    if config.mode == "azure":
        return create_azure_model(config)
    if not config.api_key:
        raise ValueError("Enter a Gemini API key in Configuration.")
    return ChatGoogleGenerativeAI(model=config.model, google_api_key=config.api_key.get_secret_value(),
                                  temperature=config.temperature, max_tokens=config.max_tokens)
